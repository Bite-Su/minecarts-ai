import * as THREE from 'three';
import { Viewer } from 'prismarine-viewer/viewer/lib/viewer.js';
import { getVersion, supportedVersions } from 'prismarine-viewer/viewer/lib/version.js';
import { Vec3 } from 'vec3';
import { createRtsCamera } from './rts_camera.js';
import { createViewLighting, viewPixelRatio } from './view_quality.js';
import { createViewRange } from './view_range.js';

// Prismarine's entity models expect THREE to be available globally.
globalThis.THREE = THREE;

export function createWorldView(box, ready, fail, sendOrder) {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    const canvas = renderer.domElement;
    let viewer;
    try {
        viewer = new Viewer(renderer, 1);
    } catch (error) {
        renderer.dispose();
        renderer.forceContextLoss();
        throw error;
    }
    box.append(canvas);
    const lighting = createViewLighting(viewer, renderer);
    const range = createViewRange();
    const rts = createRtsCamera(viewer, box, sendOrder);
    const worker = viewer.world.workers[0];
    const meshFocus = new THREE.Vector3(Infinity, Infinity, Infinity);
    const fps = document.createElement('span');
    fps.className = 'view-fps';
    box.parentElement.querySelector('.view-ctl').prepend(fps);
    let animation;
    let started = false;
    let hasGeometry = false;
    let last = performance.now();
    let previousFrame = last;
    let frames = 0;

    function resize() {
        const { clientWidth: width, clientHeight: height } = box;
        if (!width || !height) return;
        const ratio = viewPixelRatio(width, height, window.devicePixelRatio || 1);
        renderer.setDrawingBufferSize(width, height, ratio);
        viewer.camera.aspect = width / height;
        viewer.camera.updateProjectionMatrix();
        rts.resize(width, height);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    window.addEventListener('resize', resize);
    canvas.addEventListener('webglcontextlost', fail);
    worker.addEventListener('error', fail);
    worker.addEventListener('message', ({ data }) => {
        if (data.type === 'geometry') {
            lighting.sectionChanged(data.key);
            const { sx, sz } = data.geometry;
            const key = `${sx - 8},${sz - 8}`;
            if (viewer.world.loadedChunks[key]) range.add(key);
            hasGeometry = true;
        }
    });
    function render(now) {
        try {
            viewer.update();
            const seconds = Math.min(0.1, (now - previousFrame) / 1000);
            previousFrame = now;
            const radius = range.update(viewer.camera.position, seconds);
            const camera = rts.update(seconds, radius);
            lighting.update(camera, now, radius, rts.center);
            renderer.render(viewer.scene, camera);
            if (!started && hasGeometry && viewer.world.material.map?.image) {
                started = true;
                ready();
                resize();
            }
            frames++;
            if (now - last >= 1000) {
                fps.textContent = `${Math.round(frames * 1000 / (now - last))} FPS`;
                frames = 0;
                last = now;
            }
            animation = requestAnimationFrame(render);
        } catch (error) {
            fail(error);
        }
    }
    animation = requestAnimationFrame(render);

    return {
        receive(event, data) {
            switch (event) {
                case 'version': {
                    rts.reset();
                    range.reset();
                    meshFocus.set(Infinity, Infinity, Infinity);
                    hasGeometry = false;
                    // Chunk IDs must be decoded with the server version, even if
                    // the closest available texture atlas is from an older patch.
                    const assets = getVersion(data) ?? supportedVersions.at(-1);
                    viewer.setVersion(assets);
                    if (assets !== data) worker.postMessage({ type: 'version', version: data });
                    break;
                }
                case 'environment':
                    lighting.sync(data, performance.now());
                    range.setDistance(data.distance);
                    break;
                case 'position':
                    if (meshFocus.distanceToSquared(data.pos) >= 64) {
                        meshFocus.copy(data.pos);
                        worker.postMessage({ type: 'focus', pos: data.pos });
                    }
                    viewer.setFirstPersonCamera(data.pos, data.yaw, data.pitch);
                    break;
                case 'entity': {
                    viewer.updateEntity(data);
                    rts.receive(event, data);
                    break;
                }
                case 'route':
                case 'control': rts.receive(event, data); break;
                case 'loadChunk': viewer.addColumn(data.x, data.z, data.chunk); break;
                case 'unloadChunk':
                    range.remove(data.x, data.z);
                    viewer.removeColumn(data.x, data.z);
                    break;
                case 'blockUpdate': {
                    const { x, y, z } = data.pos;
                    viewer.setBlockStateId(new Vec3(x, y, z), data.stateId);
                    rts.receive(event, data);
                    break;
                }
                case 'unavailable': fail(new Error('World stream unavailable')); break;
            }
        },
        close() {
            cancelAnimationFrame(animation);
            rts.close();
            observer.disconnect();
            window.removeEventListener('resize', resize);
            canvas.removeEventListener('webglcontextlost', fail);
            worker.removeEventListener('error', fail);
            worker.terminate();
            viewer.scene.traverse(object => {
                object.geometry?.dispose();
                object.material?.dispose();
            });
            lighting.dispose();
            renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
            fps.remove();
        },
    };
}
