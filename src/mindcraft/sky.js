import * as THREE from 'three';

// All colors are in the viewer's existing display space. The background,
// horizon fog and terrain light share one clock for each open agent card.
const day = {
    horizon: 0xc3e1f9, zenith: 0x4e94e9, cloud: 0xfffdf3,
    ambient: 0xe0ecff, sun: 0xfff4dc,
};
const dusk = {
    horizon: 0xffb173, zenith: 0x535797, cloud: 0xffbc9b,
    ambient: 0xe4c4d8, sun: 0xffad68,
};
const night = {
    horizon: 0x263451, zenith: 0x060d24, cloud: 0x42496a,
    ambient: 0x9db8f3, sun: 0xc6d9ff,
};

// The shader draws on the far plane, following camera rotation only. Use
// the same sky direction for the sun, moon and the warm glow at sunset.
const vertexShader = `
    varying vec3 ray;
    void main() {
        ray = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.0);
        gl_Position = clip.xyww;
    }
`;

const fragmentShader = `
    varying vec3 ray;
    uniform vec3 horizon;
    uniform vec3 zenith;
    uniform vec3 cloud;
    uniform vec3 sunDir;
    uniform float stars;
    uniform vec2 drift;

    float hash(vec2 tile) {
        vec3 p = fract(vec3(tile.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
    }

    float cloudMask(vec2 cell) {
        float shape = hash(floor(cell / 5.0)) * 0.48
                    + hash(floor(cell / 2.0)) * 0.35 + hash(cell) * 0.17;
        return step(0.61, shape);
    }

    void main() {
        vec3 d = normalize(ray);
        float height = max(d.y, 0.0);
        vec3 color = mix(horizon, zenith, pow(height, 0.55));
        float facing = dot(d, sunDir);
        float glow = max(0.0, 1.0 - abs(sunDir.y) * 3.0);
        color += vec3(0.17, 0.065, 0.018) * glow * pow(max(0.0, facing), 5.0);
        if (stars > 0.0 && height > 0.0) {
            vec2 cell = d.xz / (1.0 + height) * 300.0;
            float light = hash(floor(cell));
            vec2 delta = abs(fract(cell) - 0.5);
            float star = 1.0 - smoothstep(0.13, 0.32, max(delta.x, delta.y));
            color += vec3(0.91, 0.94, 1.0) * star * step(0.994, light)
                * stars * smoothstep(0.03, 0.3, height);
        }

        // The solar orbit is tilted slightly toward the south at noon.
        vec3 axis = normalize(vec3(0.0, -0.25, 1.0));
        vec2 uv = vec2(dot(d, axis), dot(d, cross(axis, sunDir)));
        float edge = max(abs(uv.x), abs(uv.y));
        float disk = 1.0 - smoothstep(0.079, 0.081, edge);
        vec3 body = vec3(1.0, 0.99, 0.85);
        if (facing < 0.0) {
            float crater = hash(floor(uv * 48.0));
            body = vec3(0.86, 0.91, 1.0) * (0.83 + 0.17 * step(0.28, crater));
        }
        float above = smoothstep(-0.025, 0.035, d.y);
        color += body * pow(abs(facing), 32.0) * above * (facing > 0.0 ? 0.34 : 0.1);
        color = mix(color, body, disk * above);

        // Project a drifting grid onto a horizontal layer. A second sample
        // shades the leading edge of each block of cloud.
        if (height > 0.065) {
            vec2 p = d.xz * 18.0 / height + drift;
            float top = cloudMask(floor(p));
            float base = cloudMask(floor(p + d.xz * 0.5));
            float opacity = max(top, base) * smoothstep(0.065, 0.25, height);
            color = mix(color, cloud * (0.87 + 0.13 * top), opacity * 0.86);
        }
        gl_FragColor = vec4(color, 1.0);
    }
`;

export function createSky(viewer) {
    const { scene, ambientLight, directionalLight } = viewer;
    const uniforms = {
        horizon: { value: scene.background },
        zenith: { value: new THREE.Color() },
        cloud: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3() },
        stars: { value: 0 },
        drift: { value: new THREE.Vector2() },
    };
    const sky = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({
        uniforms, vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    scene.add(sky);

    let ticks = 6000;
    let timestamp = 0;
    let running = false;
    let overworld = true;
    const tint = new THREE.Color();
    const lightDirection = new THREE.Vector3();

    function sync(data, now) {
        ticks = data.time;
        timestamp = now;
        running = data.running;
        overworld = data.dimension === 'overworld';
    }

    function update(now, overhead) {
        // Cap interpolation if the server stops sending time packets.
        const elapsed = running ? THREE.MathUtils.clamp(now - timestamp, 0, 1500) : 0;
        const time = overworld ? ticks + elapsed / 50 : 6000;
        const angle = time * Math.PI / 12000;
        const altitude = Math.sin(angle);
        const daylight = THREE.MathUtils.smoothstep(altitude, -0.2, 0.32);
        const twilight = 1 - THREE.MathUtils.smoothstep(Math.abs(altitude), 0, 0.32);

        function blend(color, key) {
            color.setHex(night[key]).lerp(tint.setHex(day[key]), daylight).lerp(tint.setHex(dusk[key]), twilight);
        }
        blend(scene.background, 'horizon');
        blend(uniforms.zenith.value, 'zenith');
        blend(uniforms.cloud.value, 'cloud');
        blend(ambientLight.color, 'ambient');
        blend(directionalLight.color, 'sun');
        ambientLight.intensity = THREE.MathUtils.lerp(overhead ? 0.64 : 0.38, 0.72, daylight);
        directionalLight.intensity = THREE.MathUtils.lerp(0.19, 0.48, daylight);
        sky.visible = !overhead && overworld;
        uniforms.stars.value = 1 - THREE.MathUtils.smoothstep(altitude, -0.32, -0.03);
        uniforms.drift.value.set(viewer.camera.position.x / 10 + now / 4800, viewer.camera.position.z / 10);
        const sun = uniforms.sunDir.value.set(Math.cos(angle), altitude, altitude * 0.25).normalize();
        lightDirection.copy(sun);
        if (altitude < -0.15) lightDirection.negate();
        // Keep low-angle shadows within the local terrain shadow map.
        lightDirection.y = Math.max(0.24, lightDirection.y);
        return lightDirection.normalize();
    }

    return { sync, update };
}
