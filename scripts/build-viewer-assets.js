// Build both files from the same asset set. The viewer bundled with the
// 1.21.4 label only lists 1.21.1 blocks. In minecraft-assets 1.19.0 the
// 26.1 tables also contain the 1.21.4–1.21.11 additions and their models.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { makeTextureAtlas } from 'prismarine-viewer/viewer/lib/atlas.js';
import { prepareBlocksStates } from 'prismarine-viewer/viewer/lib/modelsBuilder.js';

const resolve = createRequire(import.meta.url).resolve;
const directory = path.dirname(resolve('minecraft-assets/minecraft-assets/data/26.1/blocks_states.json'));
const output = path.join(path.dirname(resolve('prismarine-viewer/package.json')), 'public');
const blocksStates = JSON.parse(readFileSync(path.join(directory, 'blocks_states.json'), 'utf8'));
const blocksModels = JSON.parse(readFileSync(path.join(directory, 'blocks_models.json'), 'utf8'));

// Newer glass and redstone textures wrap the sprite name in an object.
for (const model of Object.values(blocksModels)) {
    for (const [key, texture] of Object.entries(model.textures ?? {})) {
        if (texture.sprite) model.textures[key] = texture.sprite;
    }
}
const atlas = makeTextureAtlas({ directory });
const states = prepareBlocksStates({ blocksStates, blocksModels }, atlas);
states.chain = states.iron_chain;

// These block entities are drawn by a separate renderer in the game. Their
// block models only specify a particle texture. Give them a static silhouette
// so they stay visible and selectable in both cameras.
function box(from, to, texture) {
    const sides = ['up', 'down', 'north', 'south', 'east', 'west'];
    const faces = Object.fromEntries(sides.map(side => [side, { texture }]));
    return { from, to, faces };
}

function blockEntity(name, surface) {
    const metal = atlas.json.textures.iron_block;
    if (name.endsWith('chest')) {
        return [
            box([1, 0, 1], [15, 9, 15], surface),
            box([1, 9, 1], [15, 14, 15], surface),
            box([7, 7, 0], [9, 11, 1], metal),
        ];
    }
    if (name.endsWith('copper_golem_statue')) {
        return [
            box([4, 0, 5], [7, 4, 11], surface), box([9, 0, 5], [12, 4, 11], surface),
            box([3, 4, 5], [13, 9, 11], surface), box([4, 9, 4], [12, 15, 12], surface),
            box([7, 10, 2], [9, 13, 4], surface),
        ];
    }
    if (name.endsWith('_hanging_sign')) {
        return [
            box([1, 2, 7], [15, 11, 9], surface),
            box([3, 11, 7], [4, 16, 9], metal), box([12, 11, 7], [13, 16, 9], metal),
        ];
    }
    if (name.endsWith('_wall_sign')) return [box([0, 4, 14], [16, 13, 16], surface)];
    if (name.endsWith('_sign')) {
        return [box([7, 0, 7], [9, 8, 9], surface), box([0, 8, 7], [16, 16, 9], surface)];
    }
}

for (const [name, state] of Object.entries(states)) {
    const model = state.variants?.['']?.model;
    if (!model?.textures?.particle || model.elements.length) continue;
    const elements = blockEntity(name, model.textures.particle);
    if (!elements) continue;
    const shape = { elements, ao: false };
    state.variants = {};
    if (name.endsWith('_sign') && !name.includes('_wall_')) {
        for (let i = 0; i < 16; i++) state.variants[`rotation=${i}`] = { model: shape, y: 180 + i * 22.5 };
    } else {
        for (const [i, face] of ['north', 'east', 'south', 'west'].entries()) {
            state.variants[`facing=${face}`] = { model: shape, y: i * 90 };
        }
    }
}

writeFileSync(path.join(output, 'textures/1.21-modern.png'), atlas.image);
writeFileSync(path.join(output, 'blocksStates/1.21-modern.json'), JSON.stringify(states));
