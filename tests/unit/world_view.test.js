import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { Vec3 } from 'vec3';
import { Vector3 } from 'three';
import { attachWorldStream } from '../../src/agent/vision/world_stream.js';
import { attachViewer, wantsJpeg } from '../../src/mindcraft/viewer_bridge.js';
import { blockAtHit } from '../../src/mindcraft/rts_orders.js';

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
    const bot = Object.assign(new EventEmitter(), {
        username: 'Test', version: '1.20.1', entities: {},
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
