import { setTimeout as delay } from 'node:timers/promises';
import { WorldView } from 'prismarine-viewer/viewer/lib/worldView.js';

export const VIEW_DISTANCE = 8;
const EVENTS = ['loadChunk', 'unloadChunk', 'blockUpdate', 'entity'];

export function viewDistance(bot) {
    const requested = bot.settings?.viewDistance;
    const server = bot.game?.serverViewDistance;
    const client = requested === 'tiny' ? 6 : requested;
    return Math.min(VIEW_DISTANCE, client > 0 ? client : VIEW_DISTANCE, server > 0 ? server : VIEW_DISTANCE);
}

// WorldView enumerates columns in a spiral. Send the nearest 3×3 immediately,
// then leave time for movement, orders and the browser's meshing worker.
class StreamingView extends WorldView {
    async _loadChunks(positions) {
        for (let i = 0; i < positions.length; i += 9) {
            if (i) await delay(45);
            if (!this.listenerCount('loadChunk')) return;
            const batch = positions.slice(i, i + 9).filter(pos => !this.loadedChunks[`${pos.x},${pos.z}`]);
            await Promise.all(batch.map(pos => this.loadChunk(pos)));
        }
    }
}

// One set of live bot listeners per agent. Late subscribers get a fresh snapshot
// of the current columns and entities without interrupting existing viewers.
export function attachWorldStream(socket, getBot) {
    const viewers = new Set();
    const snapshots = new Map();
    let live;
    let bot;
    let generation = 0;
    let route = [];
    let firstStep;

    function send(event, data, target) {
        if (target && !viewers.has(target)) return;
        socket.emit('world-data', event, data, target);
    }

    function pose() {
        const { position, yaw, pitch } = bot.entity;
        return { pos: position, yaw, pitch };
    }

    function environment() {
        return {
            time: bot.time?.timeOfDay ?? 6000,
            running: bot.time?.doDaylightCycle === true,
            dimension: bot.game?.dimension ?? 'overworld',
            distance: viewDistance(bot),
        };
    }

    function syncTime() {
        if (viewDistance(bot) !== live.viewDistance) return restart();
        send('environment', environment());
    }

    function unload(pos) {
        if (live.loadedChunks[`${pos.x},${pos.z}`]) live.unloadChunk(pos);
    }

    function sendRoute(target) {
        // Copy just the next waypoints. The pathfinder removes completed
        // steps from the array it published in path_update.
        const points = route.slice(0, 128).map(({ x, y, z }) => [x, y, z]);
        send('route', points, target);
        if (!target) firstStep = route[0];
    }

    function updateRoute({ path, status }) {
        route = status === 'noPath' ? [] : path;
        sendRoute();
    }

    function clearRoute() {
        route = [];
        if (firstStep) sendRoute();
    }

    const pathEvents = {
        path_update: updateRoute, path_reset: clearRoute, path_stop: clearRoute,
        goal_updated: clearRoute, goal_reached: clearRoute, death: clearRoute,
    };

    function move() {
        send('position', pose());
        if (route[0] !== firstStep) sendRoute();
        const current = generation;
        live.updatePosition(bot.entity.position).catch(error => {
            if (current === generation) fail(error);
        });
    }

    function stop() {
        if (!live) return;
        generation++;
        bot.off('move', move);
        bot.off('spawn', restart);
        bot.off('time', syncTime);
        bot.off('chunkColumnUnload', unload);
        for (const snapshot of snapshots.values()) snapshot.removeAllListeners();
        snapshots.clear();
        for (const [event, handler] of Object.entries(pathEvents)) bot.off(event, handler);
        route = [];
        firstStep = undefined;
        live.removeListenersFromBot(bot);
        live.removeAllListeners();
        live = null;
    }

    function fail(error) {
        console.warn('World stream unavailable:', error.message);
        send('unavailable');
        stop();
    }

    function restart() {
        stop();
        start();
    }

    function start(target) {
        const current = generation;
        if (!target) bot = getBot();
        if (!bot?.entity || !bot.world) return send('unavailable', null, target);
        const view = new StreamingView(bot.world, viewDistance(bot), bot.entity.position);
        send('version', bot.version, target);
        send('environment', environment(), target);
        send('position', pose(), target);
        if (target && route.length) sendRoute(target);
        for (const event of EVENTS) {
            view.on(event, data => {
                if (current !== generation) return;
                if (target && event === 'loadChunk' && !live.loadedChunks[`${data.x},${data.z}`]) return;
                send(event, data, target);
            });
        }
        // listenToBot immediately emits existing entities, even for a snapshot.
        view.listenToBot(bot);
        if (target) {
            view.removeListenersFromBot(bot);
            snapshots.set(target, view);
        } else {
            live = view;
            bot.on('move', move);
            bot.on('spawn', restart);
            bot.on('time', syncTime);
            bot.on('chunkColumnUnload', unload);
            for (const [event, handler] of Object.entries(pathEvents)) bot.on(event, handler);
        }
        view.init(bot.entity.position).catch(error => {
            if (current !== generation) return;
            if (target) send('unavailable', null, target);
            else fail(error);
        }).finally(() => {
            if (snapshots.get(target) === view) snapshots.delete(target);
        });
    }

    socket.on('watch-world', id => {
        viewers.add(id);
        start(live ? id : undefined);
    });
    socket.on('unwatch-world', id => {
        viewers.delete(id);
        snapshots.get(id)?.removeAllListeners();
        snapshots.delete(id);
        if (!viewers.size) stop();
    });
    socket.on('disconnect', () => {
        viewers.clear();
        stop();
    });
}
