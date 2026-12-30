import * as THREE from 'three';
import { createSky } from './sky.js';

// Keep small, high-DPI cards sharp without multiplying the cost of fullscreen
// rendering. Always draw at least one device pixel per CSS pixel.
export function viewPixelRatio(width, height, deviceRatio) {
    return Math.max(1, Math.min(deviceRatio, 2, Math.sqrt(3_000_000 / (width * height))));
}

function terrainTexture(source, renderer) {
    // The loader shares its texture between agent cards. Each card owns a
    // separate WebGL context and may be closed while another is still open.
    const texture = source.clone();
    texture.magFilter = THREE.NearestFilter;
    if (renderer.capabilities.isWebGL2) {
        texture.minFilter = THREE.NearestMipmapLinearFilter;
        texture.generateMipmaps = true;
        const gl = renderer.getContext();
        texture.onUpdate = () => {
            // Each atlas tile is 16×16. Beyond level 4 the GPU would start
            // averaging unrelated blocks together. Three r128 invokes this
            // hook with the uploaded texture still bound.
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
        };
    }
    texture.needsUpdate = true;
    return texture;
}

// With MSAA a fragment's center can be outside the covered triangle. Pick
// a covered sample for UVs so a tile edge never reads its atlas neighbor.
function centroidUVs(shader) {
    for (const stage of ['vertex', 'fragment']) {
        const chunk = `uv_pars_${stage}`;
        shader[`${stage}Shader`] = shader[`${stage}Shader`].replace(
            `#include <${chunk}>`, THREE.ShaderChunk[chunk].replace('varying vec2 vUv', 'centroid varying vec2 vUv'),
        );
    }
}

export function createViewLighting(viewer, renderer) {
    const { scene, directionalLight: sun, world } = viewer;
    const sky = createSky(viewer);
    const edge = { value: new THREE.Vector3() };
    world.material.onBeforeCompile = shader => {
        if (renderer.capabilities.isWebGL2) centroidUVs(shader);
        // Standard fog measures view-space Z. Use ground distance instead
        // so terrain blends at the same radius even in a wide viewport.
        shader.uniforms.viewEdge = edge;
        shader.vertexShader = `uniform vec3 viewEdge;\n` + shader.vertexShader.replace(
            '#include <fog_vertex>', `
            vec2 ground = (modelMatrix * vec4(transformed, 1.0)).xz;
            float range = distance(ground, viewEdge.xy);
            fogDepth = isOrthographic
                ? 1024.0 + 1024.0 * (range - viewEdge.z + 9.0) / 9.0
                : range;`,
        );
    };
    scene.fog = new THREE.Fog(scene.background, 24, 54);
    scene.add(sun.target);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const size = Math.min(2048, renderer.capabilities.maxTextureSize);
    sun.shadow.mapSize.set(size, size);
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 164 });
    sun.shadow.camera.updateProjectionMatrix();
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5 });
    world.material.shadowSide = THREE.DoubleSide;
    const previousDirection = new THREE.Vector3();
    let dirty = true;
    let nextShadow = 0;
    let atlas;

    function sectionChanged(key) {
        dirty = true;
        const mesh = world.sectionMeshs[key];
        if (!mesh || !mesh.geometry.attributes.position.count) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth;
    }

    function update(camera, now, radius, center) {
        const map = world.material.map;
        if (map?.image && map !== atlas) {
            atlas?.dispose();
            atlas = terrainTexture(map, renderer);
            world.material.map = atlas;
            depth.map = atlas;
            depth.needsUpdate = true;
            dirty = true;
        }
        const overhead = camera.isOrthographicCamera;
        const direction = sky.update(now, overhead);
        const eye = viewer.camera.position;
        edge.value.set(eye.x, eye.z, radius);
        scene.fog.color.copy(scene.background);
        // RTS projects from 512 blocks away. Keep regular fog off overlays.
        scene.fog.near = overhead ? 1024 : radius * 0.65;
        scene.fog.far = overhead ? 2048 : radius;

        // Only terrain casts shadows. Reuse the depth map while the user
        // rotates, pans or zooms, and coalesce bursts of incoming chunks.
        const position = overhead ? center : eye;
        if (sun.target.position.distanceToSquared(position) > 16 ||
            previousDirection.distanceToSquared(direction) > 0.00001) dirty = true;
        if (dirty && atlas && now >= nextShadow) {
            previousDirection.copy(direction);
            sun.target.position.copy(position);
            sun.position.copy(position).addScaledVector(direction, 82);
            renderer.shadowMap.needsUpdate = true;
            nextShadow = now + 150;
            dirty = false;
        }
    }

    sun.position.set(0, 82, 20);
    return {
        sync: sky.sync,
        sectionChanged,
        update,
        dispose() {
            sun.shadow.dispose();
            depth.dispose();
            atlas?.dispose();
        },
    };
}
