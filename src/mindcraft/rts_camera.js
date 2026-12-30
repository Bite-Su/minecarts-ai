import * as THREE from 'three';
import { createRtsOrders } from './rts_orders.js';

const ELEVATION = THREE.MathUtils.degToRad(55);
const PAN_LIMIT = 88;
const PAN_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

// The world stream omits the observing bot. At yaw zero its visor faces -Z.
function createAgentMarker() {
    const marker = new THREE.Group();
    const cube = new THREE.BoxGeometry();
    const shell = new THREE.MeshLambertMaterial({ color: 0xb5c7dc });
    const joints = new THREE.MeshLambertMaterial({ color: 0x253443 });
    const armor = new THREE.MeshLambertMaterial({ color: 0x17b59a });
    const accent = new THREE.MeshBasicMaterial({ color: 0x64ffbc });

    function part(material, width, height, depth, x, y, z) {
        const mesh = new THREE.Mesh(cube, material);
        mesh.scale.set(width, height, depth);
        mesh.position.set(x, y, z);
        marker.add(mesh);
    }
    part(shell, 0.6, 0.55, 0.56, 0, 1.525, 0);
    part(joints, 0.53, 0.27, 0.08, 0, 1.5, -0.27);
    part(armor, 0.52, 0.65, 0.35, 0, 0.925, 0);
    for (const side of [-1, 1]) {
        part(accent, 0.08, 0.1, 0.02, side * 0.13, 1.5, -0.31);
        part(shell, 0.19, 0.56, 0.26, side * 0.37, 0.94, 0);
        part(joints, 0.22, 0.6, 0.28, side * 0.14, 0.3, 0);
    }

    // A dark edge keeps the marker legible on sand and snow.
    function addRing(material, y, border) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.72 - border, 0.82 + border, 48), material);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = y;
        marker.add(ring);
    }
    addRing(joints, 0.025, 0.04);
    addRing(accent, 0.04, 0);
    marker.visible = false;
    return marker;
}

export function createRtsCamera(viewer, box, sendOrder) {
    const stage = box.parentElement;
    const canvas = viewer.domElement;
    const label = box.querySelector('.rts-label');
    const followButton = box.querySelector('.rts-center');
    const firstPerson = stage.querySelector('[data-camera="fpv"]');
    const overhead = stage.querySelector('[data-camera="rts"]');
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1024);
    const marker = createAgentMarker();
    viewer.scene.add(marker);
    const center = new THREE.Vector3();
    const projected = new THREE.Vector3();
    let angle = Math.PI / 4;
    let span = 20;
    let requestedSpan = span;
    let following = true;
    let width = 1;
    let height = 1;
    let drag;
    const keys = new Set();
    const events = new AbortController();
    const options = { signal: events.signal };
    const orders = createRtsOrders(viewer, box, camera, sendOrder, options);

    function resize(w, h) {
        width = w;
        height = h;
        camera.top = span / 2;
        camera.bottom = -camera.top;
        camera.right = camera.top * width / height;
        camera.left = -camera.right;
        camera.updateProjectionMatrix();
    }

    function setFollow(value) {
        following = value;
        followButton.classList.toggle('following', value);
        followButton.querySelector('b').textContent = value ? 'Following' : 'Follow';
    }

    // Map screen displacement to the horizontal plane, accounting for tilt.
    function pan(dx, dy) {
        if (!dx && !dy) return;
        if (following) setFollow(false);
        const down = dy / Math.sin(ELEVATION);
        center.x += dx * Math.cos(angle) + down * Math.sin(angle);
        center.z += down * Math.cos(angle) - dx * Math.sin(angle);
    }

    function releaseInput() {
        keys.clear();
        if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
        drag = null;
    }

    function focusCamera() {
        if (marker.visible) canvas.focus({ preventScroll: true });
    }

    function switchMode(enabled) {
        releaseInput();
        marker.visible = enabled;
        orders.setEnabled(enabled);
        box.classList.toggle('rts', enabled);
        firstPerson.setAttribute('aria-pressed', String(!enabled));
        overhead.setAttribute('aria-pressed', String(enabled));
        canvas.tabIndex = enabled ? 0 : -1;
        setFollow(true);
        focusCamera();
    }

    firstPerson.addEventListener('click', () => switchMode(false), options);
    overhead.addEventListener('click', () => switchMode(true), options);
    stage.querySelector('.full-btn').addEventListener('click', focusCamera, options);
    followButton.addEventListener('click', () => {
        setFollow(true);
        focusCamera();
    }, options);
    canvas.setAttribute('aria-label', `${label.textContent} camera`);
    canvas.addEventListener('keydown', event => {
        if (!marker.visible || event.altKey || event.ctrlKey || event.metaKey) return;
        const { code } = event;
        if (PAN_KEYS.has(code)) keys.add(code);
        else if (code === 'Space') setFollow(true);
        else if (code === 'KeyQ' || code === 'KeyE') {
            if (!event.repeat) angle += (code === 'KeyQ' ? -1 : 1) * Math.PI / 4;
        } else return;
        event.preventDefault();
    }, options);
    canvas.addEventListener('keyup', event => keys.delete(event.code), options);
    canvas.addEventListener('blur', releaseInput, options);
    window.addEventListener('blur', releaseInput, options);
    canvas.addEventListener('pointerdown', event => {
        if (!marker.visible || drag || (event.button !== 0 && event.button !== 1)) return;
        event.preventDefault();
        focusCamera();
        canvas.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    }, options);
    canvas.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(drag.x - event.clientX, drag.y - event.clientY) < 4) return;
        drag.moved = true;
        const scale = span / height;
        pan((drag.x - event.clientX) * scale, (drag.y - event.clientY) * scale);
        drag.x = event.clientX;
        drag.y = event.clientY;
    }, options);
    canvas.addEventListener('pointerup', event => {
        if (drag?.id === event.pointerId && !drag.moved && event.button === 0) orders.click(event, false);
    }, options);
    canvas.addEventListener('lostpointercapture', () => { drag = null; }, options);
    canvas.addEventListener('wheel', event => {
        if (!marker.visible || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 32);
        requestedSpan = THREE.MathUtils.clamp(requestedSpan * Math.exp(delta * 0.0015), 6, 72);
    }, { ...options, passive: false });

    function update(seconds, radius) {
        if (!marker.visible) return viewer.camera;
        // Project the tilted viewport onto the ground. Reserve its half
        // diagonal so rotating a zoomed-out camera never exposes a corner.
        const diagonal = Math.hypot(width / height, 1 / Math.sin(ELEVATION));
        const visibleSpan = Math.min(requestedSpan, 2 * radius / diagonal);
        if (span !== visibleSpan) {
            span = visibleSpan;
            resize(width, height);
        }
        // Use the same interpolated pose as FPV, without inheriting its rotation.
        const feet = marker.position.copy(viewer.camera.position);
        feet.y -= viewer.playerHeight;
        marker.rotation.y = viewer.camera.rotation.y;
        if (following) center.copy(feet);
        if (keys.size) {
            const dx = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
            const dy = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
            const step = span * seconds / Math.max(1, Math.hypot(dx, dy));
            pan(dx * step, dy * step);
        }
        const limit = Math.max(0, Math.min(PAN_LIMIT, radius - span * diagonal / 2));
        const distance = Math.hypot(center.x - feet.x, center.z - feet.z);
        if (distance > limit) {
            center.x = feet.x + (center.x - feet.x) * limit / distance;
            center.z = feet.z + (center.z - feet.z) * limit / distance;
        }
        camera.position.setFromSphericalCoords(512, Math.PI / 2 - ELEVATION, angle).add(center);
        camera.lookAt(center);
        camera.updateMatrixWorld();
        orders.update(feet);

        projected.copy(feet);
        projected.y += 2.35;
        projected.project(camera);
        const left = (1 + projected.x) * width / 2;
        const top = (1 - projected.y) * height / 2;
        label.style.transform = `translate(${left}px, ${top}px) translate(-50%, -100%)`;
        // Project the agent's heading into screen space so the arrow stays
        // readable even when the model is facing away or under a roof.
        const bearing = angle - marker.rotation.y;
        const heading = Math.atan2(Math.sin(bearing), Math.cos(bearing) * Math.sin(ELEVATION));
        label.style.setProperty('--heading', `${heading}rad`);
        return camera;
    }

    return {
        center,
        resize,
        update,
        receive: orders.receive,
        reset() {
            releaseInput();
            setFollow(true);
            orders.reset();
        },
        close() {
            switchMode(false);
            events.abort();
        },
    };
}
