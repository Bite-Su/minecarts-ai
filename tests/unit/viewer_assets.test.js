import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { Vec3 } from 'vec3';
import minecraftData from 'minecraft-data';
import { World } from 'prismarine-viewer/viewer/lib/world.js';
import { getSectionGeometry } from 'prismarine-viewer/viewer/lib/models.js';
import { viewPixelRatio } from '../../src/mindcraft/view_quality.js';

const require = createRequire(import.meta.url);
const original = require('prismarine-viewer/public/blocksStates/1.21.4.json');
const modern = require('prismarine-viewer/public/blocksStates/1.21-modern.json');

// Exercise the same state-ID lookup, property matching and geometry builder
// as the viewer worker. A state name alone can still produce an empty mesh.
function checkBlocks(version, states, blocks) {
    const world = new World(version);
    world.addColumn(0, 0, new world.Chunk().toJson());
    const pos = new Vec3(7, -60, 7);
    for (const block of blocks) {
        assert.ok(states[block.name], block.name);
        world.setBlockStateId(pos, block.defaultState);
        const mesh = getSectionGeometry(0, -64, 0, world, states);
        assert.ok(mesh.indices.length > 0, block.name);
        assert.ok(mesh.positions.every(Number.isFinite), block.name);
        assert.ok(mesh.uvs.every(Number.isFinite), block.name);
        assert.ok(mesh.uvs.some(value => value > 1 / 64), `placeholder tile for ${block.name}`);
    }
}

for (const version of ['1.21.4', '1.21.8', '1.21.11']) {
    test(`${version} additions missing from the stock atlas have textured geometry`, () => {
        const blocks = minecraftData(version).blocksArray.filter(block => !original[block.name]);
        assert.ok(blocks.some(block => block.name === 'pale_oak_stairs'));
        checkBlocks(version, modern, blocks);
    });
}

test('stairs still render on an older server with its original atlas', () => {
    const states = require('prismarine-viewer/public/blocksStates/1.20.1.json');
    checkBlocks('1.20.1', states, [minecraftData('1.20.1').blocksByName.oak_stairs]);
});

test('the meshing worker clears a section when its last block disappears and redraws it on placement',
    { timeout: 10000 }, async t => {
        const worker = new Worker(require.resolve('prismarine-viewer/viewer/lib/worker.js'));
        t.after(() => worker.terminate());
        const world = new World('1.21.8');
        const pos = new Vec3(1, -60, 1);
        const stone = minecraftData('1.21.8').blocksByName.stone.defaultState;
        worker.postMessage({ type: 'version', version: '1.21.8' });
        worker.postMessage({ type: 'blockStates', json: { stone: modern.stone } });
        worker.postMessage({ type: 'focus', pos });
        worker.postMessage({ type: 'chunk', x: 0, z: 0, chunk: new world.Chunk().toJson() });
        for (const stateId of [stone, 0, stone]) {
            const message = once(worker, 'message');
            worker.postMessage({ type: 'blockUpdate', pos, stateId });
            worker.postMessage({ type: 'dirty', ...pos });
            const [result] = await message;
            assert.equal(result.type, 'geometry');
            assert.equal(result.geometry.positions.length > 0, stateId === stone);
            const [finished] = await once(worker, 'message');
            assert.equal(finished.type, 'sectionFinished');
        }
    });

test('HiDPI scaling stays within the pixel budget without downscaling native resolution', () => {
    assert.equal(viewPixelRatio(800, 512, 3), 2);
    assert.equal(viewPixelRatio(3840, 2160, 2), 1);
    const scale = viewPixelRatio(1600, 1000, 2);
    assert.ok(scale > 1 && 1600 * 1000 * scale ** 2 <= 3_000_001);
});
