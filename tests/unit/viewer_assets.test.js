import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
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

test('HiDPI scaling stays within the pixel budget without downscaling native resolution', () => {
    assert.equal(viewPixelRatio(800, 512, 3), 2);
    assert.equal(viewPixelRatio(3840, 2160, 2), 1);
    const scale = viewPixelRatio(1600, 1000, 2);
    assert.ok(scale > 1 && 1600 * 1000 * scale ** 2 <= 3_000_001);
});
