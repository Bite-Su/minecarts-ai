import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { build } from 'esbuild';

const resolve = createRequire(import.meta.url).resolve;
const viewerDir = path.dirname(resolve('prismarine-viewer/package.json'));

function serveBundle(app, route, options) {
    let bundle;
    app.get(route, async (req, res) => {
        try {
            bundle ??= build({
                bundle: true, write: false, minify: true,
                define: { global: 'globalThis', __dirname: 'null', 'globalThis.isElectron': 'false' },
                ...options,
            }).then(result => Buffer.from(result.outputFiles[0].contents));
            res.type('js').send(await bundle);
        } catch (error) {
            bundle = null;
            console.warn(`Could not build ${route}:`, error.message);
            res.sendStatus(503);
        }
    });
}

// Use the same registry tables as the upstream meshing build, without
// bundling every version of items, recipes and network protocols.
function meshingDependencies(builder) {
    const unused = args => ({ path: args.path, namespace: 'unused' });
    // Compressed NBT, server-side encoding and protocol validation are unused.
    builder.onResolve({ filter: /^(zlib|assert|util)$/ }, unused);
    builder.onResolve({ filter: /\.json$/ }, args => {
        if (!args.importer.endsWith(path.join('minecraft-data', 'data.js'))) return;
        if (/\/pc\/.*\/(blocks|blockCollisionShapes|tints|biomes|features|version)\.json$/.test(args.path)) return;
        return unused(args);
    });
    builder.onLoad({ filter: /.*/, namespace: 'unused' }, () => ({ contents: 'module.exports = undefined' }));
}

function browserUtils(builder) {
    builder.onResolve({ filter: /\/utils$/ }, args => {
        if (args.importer.startsWith(viewerDir + path.sep)) {
            return { path: path.join(viewerDir, 'viewer/lib/utils.web.js') };
        }
    });
}

// The published worker predates our below-Y=0 patches. Bundle both entries
// from the patched sources on first request, using the stock relative URLs.
export function serveViewer(app) {
    for (const dir of ['textures', 'blocksStates']) {
        app.use('/' + dir, express.static(path.join(viewerDir, 'public', dir)));
    }
    serveBundle(app, '/worker.js', {
        entryPoints: [path.join(viewerDir, 'viewer/lib/worker.js')],
        inject: [fileURLToPath(new URL('./worker_globals.js', import.meta.url))],
        plugins: [{ name: 'viewer-meshing', setup: meshingDependencies }],
    });
    serveBundle(app, '/world-view.js', {
        entryPoints: [fileURLToPath(new URL('./world_view.js', import.meta.url))],
        format: 'esm',
        plugins: [{ name: 'viewer-browser-utils', setup: browserUtils }],
    });
}

// Keep subscriptions local to each page so a browser using JPEG does not
// change the renderer used by other viewers of the same agent.
export function attachViewer(socket, agents, listeners, agentName) {
    const watching = new Map();
    socket.data.watching = watching;

    function unsubscribe(name) {
        const sub = watching.get(name);
        if (sub?.source.connected) sub.source.emit('unwatch-world', sub.id);
        watching.delete(name);
    }

    socket.on('watch-world', (name, mode) => {
        unsubscribe(name);
        const agent = agents[name];
        if (!listeners.includes(socket) || !agent?.in_game || !agent.view_on || !agent.socket) return;
        if (mode === 'jpeg') {
            watching.set(name, null);
        } else if (mode === 'webgl') {
            const id = randomUUID();
            watching.set(name, { id, source: agent.socket });
            agent.socket.emit('watch-world', id);
        }
    });
    // Only an active WebGL subscriber can address the bot that supplied its
    // scene. The page never chooses the controller ID, even after a reconnect.
    socket.on('rts-command', (name, command, reply) => {
        if (typeof reply !== 'function') return;
        const sub = watching.get(name);
        const agent = agents[name];
        if (!sub || !agent?.in_game || !agent.view_on || agent.socket !== sub.source || !sub.source.connected) {
            return reply({ error: 'This view is no longer connected.' });
        }
        sub.source.timeout(12000).emit('rts-command', sub.id, command, (err, result) => {
            reply(err ? { error: 'Agent did not respond.' } : result);
        });
    });
    socket.on('world-data', (event, data, target) => {
        const name = agentName();
        if (agents[name]?.socket !== socket || !agents[name].view_on) return;
        for (const listener of listeners) {
            const sub = listener.data.watching.get(name);
            if (sub?.source === socket && (!target || sub.id === target)) {
                listener.emit('world-data', name, event, data);
            }
        }
    });
    socket.on('disconnect', () => {
        for (const name of watching.keys()) unsubscribe(name);
    });
}

export function wantsJpeg(listener, name) {
    return !listener.data.webgl || listener.data.watching.get(name) === null;
}
