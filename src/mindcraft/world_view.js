import * as THREE from 'three';
import { Viewer } from 'prismarine-viewer/viewer/lib/viewer.js';
import { getVersion, supportedVersions } from 'prismarine-viewer/viewer/lib/version.js';
import { Vec3 } from 'vec3';
import { createRtsCamera } from './rts_camera.js';
import { createViewLighting, viewPixelRatio } from './view_quality.js';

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
    const rts = createRtsCamera(viewer, box, sendOrder);
    const worker = viewer.world.workers[0];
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
            hasGeometry = true;
        }
    });
    function render(now) {
        try {
            viewer.update();
            const seconds = Math.min(0.1, (now - previousFrame) / 1000);
            previousFrame = now;
            const camera = rts.update(seconds);
            lighting.update(camera, now);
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
                    hasGeometry = false;
                    // Chunk IDs must be decoded with the server version, even if
                    // the closest available texture atlas is from an older patch.
                    const assets = getVersion(data) ?? supportedVersions.at(-1);
                    viewer.setVersion(assets);
                    if (assets !== data) worker.postMessage({ type: 'version', version: data });
                    break;
                }
                case 'position': viewer.setFirstPersonCamera(data.pos, data.yaw, data.pitch); break;
                case 'entity': {
                    viewer.updateEntity(data);
                    rts.receive(event, data);
                    break;
                }
                case 'route':
                case 'control': rts.receive(event, data); break;
                case 'loadChunk': viewer.addColumn(data.x, data.z, data.chunk); break;
                case 'unloadChunk': viewer.removeColumn(data.x, data.z); break;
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
