import pf from 'mineflayer-pathfinder';
import { Vec3 } from 'vec3';
import { commandExists } from '../commands/index.js';
import { attackEntity, followEntity, safeToStand } from '../library/skills.js';
import { viewDistance } from './world_stream.js';

function inView(bot, pos) {
    const origin = bot.entity.position;
    const distance = viewDistance(bot);
    return ['x', 'z'].every(axis =>
        Math.abs(Math.floor(pos[axis] / 16) - Math.floor(origin[axis] / 16)) < distance);
}

function inspect(bot, target) {
    if (Number.isSafeInteger(target?.entityId)) {
        const entity = bot.entities[target.entityId];
        if (!entity || entity === bot.entity || entity.isValid === false || !inView(bot, entity.position) ||
            (target.uuid && target.uuid !== entity.uuid)) throw new Error('Entity has left the view.');
        const mob = ['mob', 'animal', 'hostile', 'passive', 'water_creature', 'ambient'].includes(entity.type);
        return {
            name: entity.username || entity.name || entity.type, entityId: entity.id, uuid: entity.uuid,
            canFollow: mob || entity.type === 'player', canAttack: mob,
        };
    }
    const { x, y, z } = target ?? {};
    const minY = bot.game.minY ?? 0;
    if (![x, y, z].every(Number.isSafeInteger) || !inView(bot, target) ||
        y < minY || y >= minY + (bot.game.height ?? 256)) throw new Error('Outside the loaded area.');
    const block = bot.blockAt(new Vec3(x, y, z));
    if (!block || block.name.endsWith('air') || (target.stateId != null && target.stateId !== block.stateId)) {
        throw new Error('Block changed or unloaded. Select it again.');
    }
    return { x, y, z, name: block.name, stateId: block.stateId };
}

export function landingPoint(bot, target) {
    let ground = new Vec3(target.x, target.y, target.z);
    let block = bot.blockAt(ground);
    // A blade of grass may be the first surface hit by the ray.
    if (block?.boundingBox === 'empty') {
        ground = ground.offset(0, -1, 0);
        block = bot.blockAt(ground);
    }
    if (!block || !safeToStand(bot, ground.offset(0, 1, 0)) || block.name === 'powder_snow') {
        throw new Error('Choose solid, safe ground with room to stand.');
    }
    const height = Math.max(...block.shapes.map(shape => shape[4]));
    if (height < 0.5 || height > 1) throw new Error('Choose a walkable surface.');
    return ground.offset(0.5, height, 0.5);
}

async function walk(bot, destination) {
    const previous = bot.pathfinder.movements;
    const moves = new pf.Movements(bot);
    moves.canDig = false;
    moves.scafoldingBlocks = [];
    moves.allow1by1towers = false;
    moves.allowParkour = false;
    moves.canOpenDoors = false;
    const goal = new pf.goals.GoalBlock(destination.x, Math.ceil(destination.y), destination.z);
    bot.pathfinder.setMovements(moves);
    try {
        await bot.pathfinder.goto(goal);
        const pos = bot.entity.position;
        return Math.abs(pos.x - destination.x) <= 0.5 && Math.abs(pos.z - destination.z) <= 0.5 &&
            Math.abs(pos.y - destination.y) < 0.65;
    } finally {
        if (bot.pathfinder.goal === goal) bot.pathfinder.setGoal(null);
        if (bot.pathfinder.movements === moves) bot.pathfinder.setMovements(previous);
    }
}

// Serialize changes of controller and action starts, not the actions themselves.
// A second click can replace an ongoing walk without queuing behind the walk.
export function attachRtsControl(socket, getAgent) {
    const viewers = new Set();
    let owner = null;
    let order = null;
    let queue = Promise.resolve();

    function publish(message = '', error = false) {
        for (const id of viewers) {
            socket.emit('world-data', 'control', {
                mode: !owner ? 'auto' : owner === id ? 'manual' : 'locked',
                order, message, error,
            }, id);
        }
    }

    async function stopOrder(agent) {
        order = null;
        await agent.actions.starting;
        if (agent.actions.currentActionLabel.startsWith('rts:')) {
            agent.bot.pathfinder.setGoal(null);
            await agent.actions.stop();
        }
    }

    async function release(id) {
        if (!owner || owner !== id) return;
        const agent = getAgent();
        try {
            await stopOrder(agent);
        } finally {
            agent.bot.off('spawn', reset);
            agent.rtsManual = false;
            owner = null;
            publish();
        }
    }

    function reset() {
        const id = owner;
        queue = queue.then(() => release(id)).catch(console.error);
    }

    async function run(agent, current, target) {
        const { bot } = agent;
        let success = false;
        let failure;
        const result = await agent.actions.runAction(`rts:${current.type}`, async () => {
            try {
                if (current !== order) return;
                if (current.type === 'move') {
                    success = await walk(bot, current.destination);
                } else {
                    const entity = bot.entities[target.entityId];
                    if (!entity || entity.uuid !== target.uuid) throw new Error('Entity has left the view.');
                    if (current.type === 'follow') success = await followEntity(bot, entity, 3);
                    else success = await attackEntity(bot, entity);
                }
            } catch (error) {
                if (error.name === 'NoPath') failure = 'No walkable path to that block.';
                else if (error.name === 'Timeout') failure = 'Path search timed out.';
                else failure = error.message;
            }
        }, { timeout: current.type === 'follow' ? -1 : 1 });
        if (order !== current) return;
        order = null;
        if (result.timedout) publish('Order timed out.', true);
        else if (result.interrupted) publish('Order interrupted.', true);
        else if (!success || !result.success) publish(failure || 'Could not reach the target.', true);
        else publish(current.type === 'move' ? 'Arrived' : 'Order complete');
    }

    async function handle(id, command) {
        const agent = getAgent();
        if (!viewers.has(id) || !agent?.bot?.entity) throw new Error('View disconnected.');
        const { type, target } = command;
        if (type === 'inspect') return inspect(agent.bot, target);
        if (type === 'auto') return release(id);
        if (owner && id !== owner) throw new Error('Another viewer has manual control.');
        if (type === 'manual') {
            if (owner === id) return;
            owner = id;
            agent.rtsManual = true;
            agent.rtsEpoch = (agent.rtsEpoch || 0) + 1;
            agent.bot.on('spawn', reset);
            try {
                if (agent.self_prompter.isActive()) void agent.self_prompter.stopLoop();
                await agent.actions.starting;
                if (!['mode:self_preservation', 'mode:self_defense'].includes(agent.actions.currentActionLabel)) {
                    await agent.actions.stop();
                }
            } catch (error) {
                await release(id);
                throw error;
            }
            publish();
            return;
        }
        if (owner !== id) throw new Error('Switch to Manual to give orders.');
        if (type === 'stop') {
            await stopOrder(agent);
            publish('Stopped');
            return;
        }
        if (!['move', 'follow', 'attack'].includes(type) || !commandExists(type === 'move' ? 'goTo' : type)) {
            throw new Error('This action is unavailable.');
        }
        const info = inspect(agent.bot, target);
        if ((type === 'move' && info.entityId != null) || (type === 'follow' && !info.canFollow) ||
            (type === 'attack' && !info.canAttack)) throw new Error('Invalid target for that action.');
        let destination = type === 'move' ? landingPoint(agent.bot, info) : null;
        if (order) {
            await stopOrder(agent);
            publish();
            // The old action can take several ticks to stop. Recheck the
            // selected block or entity before handing off to the new one.
            inspect(agent.bot, info);
            if (destination) destination = landingPoint(agent.bot, info);
        }
        if (!agent.isIdle()) throw new Error('Agent is busy defending itself.');
        if (!viewers.has(id)) return;
        const current = { type, destination, name: info.name };
        order = current;
        publish();
        run(agent, current, info).catch(error => {
            if (current !== order) return;
            order = null;
            publish(error.message, true);
        });
    }

    socket.on('watch-world', id => {
        viewers.add(id);
        publish();
    });
    socket.on('unwatch-world', id => {
        viewers.delete(id);
        if (id === owner) reset();
    });
    socket.on('disconnect', () => {
        viewers.clear();
        if (owner) reset();
    });
    socket.on('rts-command', (id, command, reply) => {
        queue = queue.then(() => handle(id, command)).then(
            result => reply(result ?? {}),
            error => reply({ error: error.message }),
        );
    });
}
