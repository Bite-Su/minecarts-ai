import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { Vec3 } from 'vec3';
import { attachWorldStream } from '../../src/agent/vision/world_stream.js';
import { attachViewer, wantsJpeg } from '../../src/mindcraft/viewer_bridge.js';

test('late viewers receive their own snapshot and share one live bot subscription', async () => {
    const socket = new EventEmitter();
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
    });
    const first = once(socket, 'column');
    socket.emit('watch-world', 'first');
    assert.deepEqual(await first, ['central column', undefined]);
    const second = once(socket, 'column');
    socket.emit('watch-world', 'second');
    assert.deepEqual(await second, ['central column', 'second']);
    assert.equal(bot.listenerCount('move'), 1);
    assert.equal(bot.listenerCount('entitySpawn'), 1);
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
    pages[1].emit('disconnect');
    assert.equal(active.size, 0);
});
