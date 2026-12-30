import * as THREE from 'three';

const routeLimit = 128;

function entityBounds(box, entity) {
    const radius = (entity.userData.width || 1) / 2;
    const { x, y, z } = entity.position;
    box.min.set(x - radius, y, z - radius);
    box.max.set(x + radius, y + (entity.userData.height || 1), z + radius);
}

function createOverlays(scene) {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const outline = new THREE.Box3Helper(new THREE.Box3(), 0xffef8d);
    const goal = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.49, 32),
        new THREE.MeshBasicMaterial({ color: 0xffc252 }));
    goal.rotation.x = -Math.PI / 2;
    const route = new THREE.InstancedMesh(new THREE.BoxGeometry(),
        new THREE.MeshBasicMaterial({ color: 0x53ffef }), routeLimit);
    route.count = 0;
    route.frustumCulled = false;
    group.add(outline, goal, route);
    const segment = new THREE.Object3D();
    let points = [];

    function drawSegment(index, start, end) {
        segment.position.copy(start).lerp(end, 0.5);
        segment.lookAt(end);
        segment.position.y += 0.09;
        segment.scale.set(0.09, 0.05, start.distanceTo(end));
        segment.updateMatrix();
        route.setMatrixAt(index, segment.matrix);
    }

    function setRoute(path) {
        points = path.slice(0, routeLimit).map(point => new THREE.Vector3(...point));
        route.count = points.length;
        for (let i = 1; i < points.length; i++) drawSegment(i, points[i - 1], points[i]);
    }

    function update(feet, target, entity, destination) {
        if (points.length) {
            drawSegment(0, feet, points[0]);
            route.instanceMatrix.needsUpdate = true;
        }
        goal.visible = !!destination;
        if (destination) {
            goal.position.copy(destination);
            goal.position.y += 0.06;
        }
        outline.visible = !!target && (target.entityId == null || !!entity);
        if (!outline.visible) return;
        if (entity) entityBounds(outline.box, entity);
        else {
            outline.box.min.copy(target);
            outline.box.max.copy(target).addScalar(1);
        }
        outline.box.expandByScalar(0.012);
    }

    return { group, setRoute, update };
}

// Bias the intersection into the hit face before flooring. This also works
// on the zero plane and in chunks with negative coordinates.
export function blockAtHit(hit) {
    const { x, y, z } = hit.point.clone().addScaledVector(hit.face.normal, -0.001).floor();
    return { x, y, z };
}

function describe(target) {
    const name = target.name.replaceAll('_', ' ');
    if (target.entityId != null) return `${name} · #${target.entityId}`;
    return `${name} · ${target.x}, ${target.y}, ${target.z}`;
}

export function createRtsOrders(viewer, box, camera, send, options) {
    const canvas = viewer.domElement;
    const overlays = createOverlays(viewer.scene);
    const tooltip = box.querySelector('.rts-tooltip');
    const selection = box.querySelector('.rts-selection');
    const status = box.querySelector('.rts-status');
    const modeButton = box.querySelector('.rts-mode');
    const stopButton = box.querySelector('.rts-stop');
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const bounds = new THREE.Box3();
    const intersection = new THREE.Vector3();
    let mode = 'auto';
    let order = null;
    let selected = null;
    let hovered = null;
    let cursor = null;
    let nextPick = 0;
    let generation = 0;
    let timer;

    function pick(event) {
        const rect = canvas.getBoundingClientRect();
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
            1 - (event.clientY - rect.top) / rect.height * 2);
        raycaster.setFromCamera(pointer, camera);
        const surfaces = Object.values(viewer.world.sectionMeshs);
        const [hit] = raycaster.intersectObjects(surfaces, true);
        let closest = hit?.distance ?? Infinity;
        let target = hit?.face ? blockAtHit(hit) : null;
        // Use the mob's hitbox, including the gaps between animated body
        // parts, but never select it through a nearer wall or roof.
        for (const entity of Object.values(viewer.entities.entities)) {
            if (entity.userData.entityId == null) continue;
            entityBounds(bounds, entity);
            if (!raycaster.ray.intersectBox(bounds, intersection)) continue;
            const distance = raycaster.ray.origin.distanceTo(intersection);
            if (distance >= closest) continue;
            closest = distance;
            target = { entityId: entity.userData.entityId };
        }
        return target;
    }

    function showStatus(message, error = false) {
        clearTimeout(timer);
        const ongoing = { move: 'Moving', follow: 'Following', attack: 'Attacking' };
        const activity = order ? `${ongoing[order.type]} · ${order.name.replaceAll('_', ' ')}` : '';
        status.textContent = message || activity;
        status.classList.toggle('error', error);
        status.hidden = !status.textContent;
        if (message) timer = setTimeout(() => showStatus(''), 3500);
    }

    function select(target) {
        selected = target;
        selection.hidden = !target;
        if (!target) return;
        selection.querySelector('span').textContent = describe(target);
        selection.querySelector('[data-order="move"]').hidden = mode !== 'manual' || target.entityId != null;
        selection.querySelector('[data-order="follow"]').hidden = mode !== 'manual' || !target.canFollow;
        selection.querySelector('[data-order="attack"]').hidden = mode !== 'manual' || !target.canAttack;
    }

    async function request(type, target) {
        const current = generation;
        const result = await send({ type, target });
        if (current !== generation) return;
        if (result.error) showStatus(result.error, true);
        else if (target || type === 'stop') select(null);
    }

    async function click(event, direct) {
        const hit = pick(event);
        const current = ++generation;
        select(null);
        if (!hit) return showStatus('Outside the loaded area.', true);
        const info = await send({ type: 'inspect', target: hit });
        if (current !== generation) return;
        if (info.error) return showStatus(info.error, true);
        select(info);
        if (!direct) return;
        if (mode !== 'manual') return showStatus('Switch to Manual to give orders.');
        if (info.entityId == null) await request('move', info);
        else if (info.canFollow) await request('follow', info);
    }

    function clearHover() {
        hovered = null;
        cursor = null;
        tooltip.hidden = true;
    }

    function positionTooltip() {
        const x = Math.max(0, Math.min(cursor.offsetX + 14, canvas.clientWidth - tooltip.offsetWidth - 6));
        tooltip.style.transform = `translate(${x}px, ${Math.max(0, cursor.offsetY - 32)}px)`;
    }

    function hover() {
        const hit = pick(cursor);
        if (!hit) {
            hovered = null;
            tooltip.hidden = true;
            return;
        }
        if (hovered && hit.entityId === hovered.entityId &&
            hit.x === hovered.x && hit.y === hovered.y && hit.z === hovered.z) return;
        hovered = hit;
        tooltip.hidden = true;
        send({ type: 'inspect', target: hit }).then(info => {
            if (hovered !== hit || info.error) return;
            tooltip.textContent = describe(info);
            tooltip.hidden = false;
            positionTooltip();
        });
    }

    function receive(event, data) {
        if (event === 'entity') {
            const mesh = viewer.entities.entities[data.id];
            if (mesh && data.name) {
                mesh.userData.entityId = data.id;
                mesh.userData.width = data.width;
                mesh.userData.height = data.height;
            }
            if (data.delete && selected?.entityId === data.id) select(null);
            if (data.delete && hovered?.entityId === data.id) clearHover();
        } else if (event === 'blockUpdate') {
            const matches = target => target?.x === data.pos.x && target.y === data.pos.y && target.z === data.pos.z;
            if (matches(selected)) select(null);
            if (matches(hovered)) {
                hovered = null;
                tooltip.hidden = true;
            }
        } else if (event === 'route') {
            overlays.setRoute(data);
        } else if (event === 'control') {
            const acquired = data.mode === 'manual' && mode !== 'manual';
            mode = data.mode;
            order = data.order;
            modeButton.textContent = { manual: 'Manual', locked: 'In use', auto: 'Auto' }[mode];
            modeButton.disabled = mode === 'locked';
            modeButton.setAttribute('aria-pressed', String(mode === 'manual'));
            modeButton.title = {
                manual: 'Return to Auto and stop manual orders',
                auto: 'Take manual control and interrupt the current task',
                locked: 'Another viewer has manual control',
            }[mode];
            stopButton.hidden = mode !== 'manual';
            select(selected);
            showStatus(acquired ? 'Right-click to move or follow · Esc to stop' : data.message, data.error);
        }
    }

    function cancel() {
        generation++;
        select(null);
        if (mode === 'manual') void request('stop');
    }

    modeButton.addEventListener('click', () => {
        canvas.focus({ preventScroll: true });
        void request(mode === 'manual' ? 'auto' : 'manual');
    }, options);
    stopButton.addEventListener('click', cancel, options);
    selection.addEventListener('click', event => {
        const type = event.target.dataset.order;
        if (!type) return;
        canvas.focus({ preventScroll: true });
        if (type === 'clear') select(null);
        else void request(type, selected);
    }, options);
    canvas.addEventListener('keydown', event => {
        if (overlays.group.visible && event.code === 'Escape' && !event.repeat) cancel();
    }, options);
    canvas.addEventListener('contextmenu', event => {
        if (!overlays.group.visible) return;
        event.preventDefault();
        canvas.focus({ preventScroll: true });
        void click(event, true);
    }, options);
    canvas.addEventListener('pointermove', event => {
        if (event.buttons || event.pointerType === 'touch') return clearHover();
        cursor = event;
        if (!tooltip.hidden) positionTooltip();
    }, options);
    canvas.addEventListener('pointerleave', clearHover, options);

    function reset() {
        generation++;
        clearHover();
        select(null);
        clearTimeout(timer);
        status.hidden = true;
    }

    return {
        receive, click,
        setEnabled(enabled) {
            if (overlays.group.visible === enabled) return;
            overlays.group.visible = enabled;
            if (!enabled) {
                reset();
                // Also releases a takeover request still in flight.
                void send({ type: 'auto' });
            }
        },
        reset() {
            reset();
            overlays.setRoute([]);
        },
        update(feet) {
            const now = performance.now();
            if (cursor && now >= nextPick) {
                nextPick = now + 100;
                hover();
            }
            const target = selected || hovered;
            const entity = viewer.entities.entities[target?.entityId];
            overlays.update(feet, target, entity, order?.destination);
        },
    };
}
