import * as THREE from 'three';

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
    const { scene, ambientLight, directionalLight: sun, world } = viewer;
    if (renderer.capabilities.isWebGL2) world.material.onBeforeCompile = centroidUVs;
    ambientLight.color.setHex(0xdee8ff);
    ambientLight.intensity = 0.72;
    sun.color.setHex(0xfff2d6);
    sun.intensity = 0.48;
    scene.background.setHex(0xb6d9ff);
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
    const offset = new THREE.Vector3(-39, 69, 32);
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

    function update(camera, now) {
        const map = world.material.map;
        if (map?.image && map !== atlas) {
            atlas?.dispose();
            atlas = terrainTexture(map, renderer);
            world.material.map = atlas;
            depth.map = atlas;
            depth.needsUpdate = true;
            dirty = true;
        }
        // The orthographic camera sits 512 blocks away for projection.
        // Apply distance fog only to the first-person camera.
        scene.fog.near = camera.isOrthographicCamera ? 1024 : 24;
        scene.fog.far = camera.isOrthographicCamera ? 2048 : 54;

        // Only terrain casts shadows. Reuse the depth map while the user
        // rotates, pans or zooms, and coalesce bursts of incoming chunks.
        const position = viewer.camera.position;
        if (sun.target.position.distanceToSquared(position) > 16) {
            sun.target.position.copy(position);
            sun.position.copy(position).add(offset);
            dirty = true;
        }
        if (dirty && atlas && now >= nextShadow) {
            renderer.shadowMap.needsUpdate = true;
            nextShadow = now + 150;
            dirty = false;
        }
    }

    sun.position.copy(offset);
    return {
        sectionChanged,
        update,
        dispose() {
            sun.shadow.dispose();
            depth.dispose();
            atlas?.dispose();
        },
    };
}
