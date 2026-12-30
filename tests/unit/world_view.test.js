import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { Vec3 } from 'vec3';
import { AmbientLight, Color, DirectionalLight, PerspectiveCamera, Scene, Vector3 } from 'three';
import { attachWorldStream, viewDistance } from '../../src/agent/vision/world_stream.js';
import { attachViewer, wantsJpeg } from '../../src/mindcraft/viewer_bridge.js';
import { blockAtHit } from '../../src/mindcraft/rts_orders.js';
import { createViewRange } from '../../src/mindcraft/view_range.js';
import { createSky } from '../../src/mindcraft/sky.js';

test('view distance follows the lower of the server, client and browser limits', () => {
    const bot = { settings: { viewDistance: 'far' }, game: { serverViewDistance: 12 } };
    assert.equal(viewDistance(bot), 8);
    bot.settings.viewDistance = 6;
    assert.equal(viewDistance(bot), 6);
    bot.game.serverViewDistance = 3;
    assert.equal(viewDistance(bot), 3);
});

test('fog reveals arriving terrain progressively and contracts on unload and reset', () => {
    const range = createViewRange();
    range.setDistance(8);
    const position = { x: -8, z: 8 };
    for (let x = -8; x <= 6; x++) {
        for (let z = -7; z <= 7; z++) range.add(`${x * 16},${z * 16}`);
    }
    const first = range.update(position, 0.1);
    const full = range.update(position, 2);
    assert.ok(first < full && full > 100);
    range.remove(-64, 0);
    assert.ok(range.update(position, 0) <= 40);
    range.add('-64,0');
    assert.equal(range.update(position, 2), full);
    range.reset();
    assert.ok(range.update(position, 2) < 16);
});

test('a frozen clock keeps the sun still and RTS retains light at midnight', () => {
    const scene = new Scene();
    scene.background = new Color();
    const ambientLight = new AmbientLight();
    const sky = createSky({ scene, ambientLight, directionalLight: new DirectionalLight(), camera: new PerspectiveCamera() });
    sky.sync({ time: 6000, running: false, dimension: 'overworld' }, 0);
    const noon = sky.update(0, false).clone();
    assert.ok(noon.y > 0.9);
    assert.deepEqual(sky.update(1500, false), noon);
    sky.sync({ time: 6000, running: true, dimension: 'overworld' }, 1500);
    assert.ok(sky.update(2500, false).x < noon.x);
    sky.sync({ time: 18000, running: false, dimension: 'overworld' }, 3000);
    sky.update(3000, false);
    const midnight = ambientLight.intensity;
    assert.equal(scene.children[0].visible, true);
    sky.update(3000, true);
    assert.equal(scene.children[0].visible, false);
    assert.ok(ambientLight.intensity > midnight);
});

test('picking a face on a chunk boundary chooses the block behind the face', () => {
    const point = new Vector3(-16, -60.2, 0.5);
    const face = { normal: new Vector3(1, 0, 0) };
    assert.deepEqual(blockAtHit({ point, face }), { x: -17, y: -61, z: 0 });
    face.normal.negate();
    assert.deepEqual(blockAtHit({ point, face }), { x: -16, y: -61, z: 0 });
});

test('late viewers receive their own snapshot and share one live bot subscription', async () => {
    const socket = new EventEmitter();
    const routes = [];
    const environments = [];
    const bot = Object.assign(new EventEmitter(), {
        username: 'Test', version: '1.20.1', entities: {},
        time: { timeOfDay: 12000, doDaylightCycle: false },
        entity: { position: new Vec3(0, -60, 0), yaw: 0, pitch: 0 },
        world: {
            getColumnAt(pos) {
                if (pos.x === 0 && pos.z === 0) return { toJson: () => 'central column' };
            },
        },
    });
    attachWorldStream(socket, () => bot);
    socket.on('world-data', (event, data, target) => {
        if (event === 'loadChunk') socket.emit('column', data.chunk, target);
        if (event === 'route') routes.push({ data, target });
        if (event === 'environment') environments.push({ ...data, target });
    });
    const first = once(socket, 'column');
    socket.emit('watch-world', 'first');
    assert.deepEqual(await first, ['central column', undefined]);
    const path = [new Vec3(1, -60, 0), new Vec3(2, -60, 0)];
    bot.emit('path_update', { status: 'success', path });
    const second = once(socket, 'column');
    socket.emit('watch-world', 'second');
    assert.deepEqual(await second, ['central column', 'second']);
    assert.equal(bot.listenerCount('move'), 1);
    assert.equal(bot.listenerCount('entitySpawn'), 1);
    assert.equal(bot.listenerCount('time'), 1);
    bot.time.timeOfDay = 18000;
    bot.emit('time');
    assert.deepEqual(environments.map(e => [e.time, e.target]), [
        [12000, undefined], [12000, 'second'], [18000, undefined],
    ]);
    path.shift();
    bot.emit('move');
    bot.emit('move');
    bot.emit('path_stop');
    assert.deepEqual(routes, [
        { data: [[1, -60, 0], [2, -60, 0]], target: undefined },
        { data: [[1, -60, 0], [2, -60, 0]], target: 'second' },
        { data: [[2, -60, 0]], target: undefined },
        { data: [], target: undefined },
    ]);
    socket.emit('unwatch-world', 'first');
    const update = once(socket, 'world-data');
    const position = new Vec3(0, -61, 0);
    bot.emit('blockUpdate', { position }, { stateId: 15 });
    assert.deepEqual(await update, ['blockUpdate', { pos: position, stateId: 15 }, undefined]);
    const unload = once(socket, 'world-data');
    bot.emit('chunkColumnUnload', position);
    assert.deepEqual(await unload, ['unloadChunk', { x: 0, z: 0 }, undefined]);
    socket.emit('unwatch-world', 'second');
    assert.deepEqual(bot.eventNames(), []);
});

test('JPEG fallback is per page, and disconnect releases the WebGL subscription', () => {
    const source = Object.assign(new EventEmitter(), { connected: true });
    const agents = { Test: { in_game: true, view_on: true, socket: source } };
    const pages = [new EventEmitter(), new EventEmitter()];
    const active = new Set();
    source.on('watch-world', id => active.add(id));
    source.on('unwatch-world', id => active.delete(id));
    for (const page of pages) {
        page.data = { webgl: true };
        attachViewer(page, agents, pages, () => null);
        page.emit('watch-world', 'Test', 'webgl');
    }
    assert.equal(active.size, 2);
    pages[0].emit('watch-world', 'Test', 'jpeg');
    assert.equal(active.size, 1);
    assert.equal(wantsJpeg(pages[0], 'Test'), true);
    assert.equal(wantsJpeg(pages[1], 'Test'), false);
    assert.equal(wantsJpeg({ data: {} }, 'Test'), true);
    const giveOrder = page => {
        let error;
        page.emit('rts-command', 'Test', { type: 'manual' }, result => { error = result.error; });
        assert.match(error, /no longer connected/);
    };
    giveOrder(pages[0]);
    agents.Test.socket = new EventEmitter();
    giveOrder(pages[1]);
    pages[1].emit('disconnect');
    assert.equal(active.size, 0);
});
