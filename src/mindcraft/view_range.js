// Measure the clear radius around the agent, including holes inside the
// server's view distance. A column counts once the worker starts drawing it.
export function createViewRange() {
    const columns = new Set();
    let distance = 4;
    let previousX, previousZ;
    let dirty = true;
    let radius = 16;
    let target = 16;

    function measure(x, z) {
        const cx = Math.floor(x / 16);
        const cz = Math.floor(z / 16);
        const rings = distance - 1;
        let nearest = rings * 16;
        for (let dx = -rings; dx <= rings; dx++) {
            for (let dz = -rings; dz <= rings; dz++) {
                const left = (cx + dx) * 16;
                const top = (cz + dz) * 16;
                if (columns.has(`${left},${top}`)) continue;
                const gapX = Math.max(0, left - x, x - left - 16);
                const gapZ = Math.max(0, top - z, z - top - 16);
                nearest = Math.min(nearest, Math.hypot(gapX, gapZ));
            }
        }
        return Math.max(12, nearest - 1);
    }

    return {
        reset() {
            columns.clear();
            radius = 16;
            dirty = true;
        },
        setDistance(value) {
            if (distance === value) return;
            distance = value;
            dirty = true;
        },
        add(key) {
            if (columns.has(key)) return;
            columns.add(key);
            dirty = true;
        },
        remove(x, z) {
            if (columns.delete(`${x},${z}`)) dirty = true;
        },
        update(position, seconds) {
            const x = Math.floor(position.x);
            const z = Math.floor(position.z);
            if (dirty || x !== previousX || z !== previousZ) {
                target = measure(x, z);
                previousX = x;
                previousZ = z;
                dirty = false;
            }
            // Hide unloaded edges immediately. Reveal new rings gradually.
            radius = Math.min(target, radius + seconds * 85);
            return radius;
        },
    };
}
