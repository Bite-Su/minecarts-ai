import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Vec3 } from 'vec3';
import { Agent } from '../../src/agent/agent.js';
import { ActionManager } from '../../src/agent/action_manager.js';
import { SelfPrompter } from '../../src/agent/self_prompter.js';
import { setSettings } from '../../src/agent/settings.js';
import { attachRtsControl, landingPoint } from '../../src/agent/vision/rts_control.js';

const gravel = { name: 'gravel', boundingBox: 'block', stateId: 12, shapes: [[0, 0, 0, 1, 1, 1]] };
const air = { name: 'air', boundingBox: 'empty' };
const target = { x: -2, y: -61, z: 1 };

function controller() {
    const socket = new EventEmitter();
    const agent = new Agent();
    agent.bot = Object.assign(new EventEmitter(), {
        entity: { position: new Vec3(0, -60, 0) },
        game: { minY: -64, height: 384 },
        entities: {},
        blockAt: pos => pos.y === -61 ? gravel : air,
        modes: { flushBehaviorLog: () => '' },
    });
    agent.actions = new ActionManager(agent);
    agent.self_prompter = new SelfPrompter(agent);
    attachRtsControl(socket, () => agent);
    const modes = {};
    socket.on('world-data', (event, data, id) => { modes[id] = data.mode; });
    socket.emit('watch-world', 'one');
    socket.emit('watch-world', 'two');
    function send(id, type, target) {
        return new Promise(resolve => socket.emit('rts-command', id, { type, target }, resolve));
    }
    return { socket, agent, send, modes };
}

test('manual control belongs to one viewer and is released on close and respawn', async () => {
    const { socket, agent, send, modes } = controller();
    assert.match((await send('one', 'move', target)).error, /Manual/);
    await Promise.all([send('one', 'manual'), send('two', 'manual')]);
    assert.deepEqual(modes, { one: 'manual', two: 'locked' });
    assert.match((await send('two', 'stop')).error, /Another viewer/);
    await send('two', 'auto');
    assert.equal(agent.rtsManual, true);
    socket.emit('unwatch-world', 'one');
    assert.match((await send('one', 'manual')).error, /disconnected/);
    assert.equal(modes.two, 'auto');
    await send('two', 'manual');
    agent.bot.emit('spawn');
    await send('two', 'inspect', target);
    assert.equal(agent.rtsManual, false);
    assert.equal(agent.bot.listenerCount('spawn'), 0);
});

test('orders reject stale blocks, out-of-view coordinates, reused entity IDs and attacks on players', async () => {
    const { agent, send } = controller();
    const block = await send('one', 'inspect', target);
    await send('one', 'manual');
    assert.match((await send('one', 'move', { ...block, stateId: 18 })).error, /changed/);
    assert.equal((await send('one', 'inspect', { ...target, x: 127 })).name, 'gravel');
    assert.match((await send('one', 'inspect', { ...target, x: 128 })).error, /Outside/);
    agent.bot.game.serverViewDistance = 4;
    assert.match((await send('one', 'inspect', { ...target, x: 64 })).error, /Outside/);
    agent.bot.entities[7] = { id: 7, type: 'player', username: 'Test', uuid: 'now', position: new Vec3(1, -60, 0) };
    const player = await send('two', 'inspect', { entityId: 7 });
    assert.equal(player.canFollow, true);
    assert.equal(player.canAttack, false);
    assert.match((await send('one', 'attack', player)).error, /Invalid target/);
    assert.match((await send('one', 'follow', { ...player, uuid: 'then' })).error, /left the view/);
});

test('landing requires clear headroom and rejects water even when there is gravel below', () => {
    const { agent } = controller();
    const bot = agent.bot;
    assert.deepEqual(landingPoint(bot, target), new Vec3(-1.5, -60, 1.5));
    bot.blockAt = pos => pos.y === -60 ? air : gravel;
    assert.throws(() => landingPoint(bot, target), /room/);
    bot.blockAt = pos => pos.y === -61 ? gravel : { ...air, name: 'water' };
    assert.throws(() => landingPoint(bot, { ...target, y: -60 }), /solid/);
});

test('a pending model reply cannot retake control after a manual session', async () => {
    setSettings({ language: 'en' });
    const { agent, send } = controller();
    let finish;
    const started = new Promise(resolve => {
        agent.prompter = { promptConvo: () => new Promise(done => { finish = done; resolve(); }) };
    });
    agent.history = { add() {}, save() {}, getHistory: () => [] };
    agent.bot_messages = [];
    agent.routeResponse = () => assert.fail('late reply was delivered');
    const pending = agent.handleMessage('system', 'go for a walk', 1);
    await started;
    await send('one', 'manual');
    assert.match(await agent.runUserCommand('ADMIN', { commandName: '!goTo' }), /Auto/);
    await send('one', 'auto');
    finish('On my way.');
    assert.equal(await pending, false);
});

test('a manual order stops on release and has its own timeout state', async () => {
    const { agent, send } = controller();
    await send('one', 'manual');
    agent.bot.pathfinder = { setGoal() {}, stop() {} };
    agent.bot.collectBlock = { cancelTask() {} };
    agent.bot.pvp = { stop() {} };
    agent.bot.stopDigging = () => {};
    agent.bot.modes.unPauseAll = () => {};
    agent.actions.timedout = true;
    const running = agent.actions.runAction('rts:move', async () => {
        while (!agent.bot.interrupt_code) await new Promise(resolve => setTimeout(resolve, 5));
    });
    await send('one', 'auto');
    const result = await running;
    assert.equal(result.interrupted, true);
    assert.equal(result.timedout, false);
    assert.equal(agent.isIdle(), true);
});
