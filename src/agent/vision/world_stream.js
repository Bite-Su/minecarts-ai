import { WorldView } from 'prismarine-viewer/viewer/lib/worldView.js';

export const VIEW_DISTANCE = 4;
const EVENTS = ['loadChunk', 'unloadChunk', 'blockUpdate', 'entity'];

// One set of live bot listeners per agent. Late subscribers get a fresh snapshot
// of the current columns and entities without interrupting existing viewers.
export function attachWorldStream(socket, getBot) {
    const viewers = new Set();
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
        const view = new WorldView(bot.world, VIEW_DISTANCE, bot.entity.position);
        send('version', bot.version, target);
        send('position', pose(), target);
        if (target && route.length) sendRoute(target);
        for (const event of EVENTS) {
            view.on(event, data => {
                if (current === generation) send(event, data, target);
            });
        }
        // listenToBot immediately emits existing entities, even for a snapshot.
        view.listenToBot(bot);
        if (target) {
            view.removeListenersFromBot(bot);
        } else {
            live = view;
            bot.on('move', move);
            bot.on('spawn', restart);
            for (const [event, handler] of Object.entries(pathEvents)) bot.on(event, handler);
        }
        view.init(bot.entity.position).catch(error => {
            if (current !== generation) return;
            if (target) send('unavailable', null, target);
            else fail(error);
        });
    }

    socket.on('watch-world', id => {
        viewers.add(id);
        start(live ? id : undefined);
    });
    socket.on('unwatch-world', id => {
        viewers.delete(id);
        if (!viewers.size) stop();
    });
    socket.on('disconnect', () => {
        viewers.clear();
        stop();
    });
}
