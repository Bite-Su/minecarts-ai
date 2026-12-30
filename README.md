![MineCARTS, a brain in a minecart overlooking a marked route through the hills](src/mindcraft/public/minecarts.webp)

# MineCARTS — A Mindcraft Fork

**Play Minecraft Java Edition by telling AI agents what to do.** Watch through their eyes, scout from above, and take control with a click when you need a precise move.

[Quick start](#install-and-run) · [Camera controls](#camera-controls) · [中文说明](#中文说明) · [Model setup](#model-customization) · [Credits](#credits)

| First person · FPV | Strategy view · RTS |
| :--- | :--- |
| [![First-person view of a mushroom forest](docs/fpv-view.webp)](docs/fpv-view.webp) | [![Overhead view of a village with a cyan path and a gold target](docs/rts-view.png)](docs/rts-view.png) |
| See the terrain and check your agent’s work up close. | Pick a destination, follow a player or target a mob. |

## Your first order

> Collect 8 oak logs, then wait where you are.

1. Send the request on an agent’s card. Open **History** to see its replies and actions, or **Inventory** to check how many logs it has.
2. Click **Show view** if the camera is closed. Switch from **FPV** to **RTS** to find a clear route through the trees.
3. Click **Auto** to take manual control. Right-click a patch of ground and watch the cyan path lead to the gold ring. Click **Manual** to return to chat.

Taking control interrupts the current action. An active goal can resume in Auto. Send one-off requests again if you interrupted them. Camera movements and direct mouse orders run without a model call.

MineCARTS is an independently maintained fork of [Mindcraft](https://github.com/mindcraft-bots/mindcraft). Mindcraft provides the agent runtime, skills and model integrations. MineCARTS adds the browser-based WebGL cameras and interactive RTS controls so you can play alongside your agents.

## Install and run

You’ll need [Minecraft Java Edition](https://www.minecraft.net/en-us/store/minecraft-java-bedrock-edition-pc), [Node.js](https://nodejs.org/) with npm and a [supported model](#model-customization). The inherited setup supports Java Edition versions up to 1.21.11. The browser controls have been tested locally with 1.20.1 and Node.js 22.

```bash
git clone https://github.com/Bite-Su/minecarts-ai.git
cd minecarts-ai
npm install
```

1. Copy `keys.example.json` to `keys.json` and fill in the key for your provider. Set `model` in [andy.json](andy.json) to match. The default profile uses OpenAI. Local models such as Ollama can run without a provider key.
2. Open a Java world to LAN on port `55916`. For a different server, edit `host`, `port` and `auth` in [settings.js](settings.js). See [online servers](#online-servers).
3. Run `npm start` in the project folder and open [MindServer](http://localhost:8080). The default agent is **andy**. Use **New agent** to add another, or **Load** to resume a saved session.

On Windows, select the native build tools in the Node.js installer if prompted. For native module problems on macOS, see the [FAQ](FAQ.md#common-issues). Node.js 24 and newer can have compatibility issues with native dependencies.

> [!CAUTION]
> Keep `allow_insecure_coding` disabled on public servers. Enabling this setting lets the model write and execute code on your computer. The sandbox can still be vulnerable to prompt injection.

## Camera controls

Open MindServer at `http://localhost:8080` (or your configured `mindserver_port`). Once an agent joins the world, click **Show view** on its card if the camera is closed. Choose **FPV** for first person or **RTS** for the overhead camera. Both cameras support fullscreen.

**Updating an existing checkout?** Run `npm install` in the project directory, restart MindServer and refresh the page. The installer builds matching block models and textures locally for newer Java 1.21 releases. This fixes white question marks on blocks like leaf litter, wildflowers and pale oak. Chests, signs and copper golem statues use simplified static models. Sign text is omitted.

### Sky and view distance

Both WebGL cameras use antialiasing, high-DPI scaling and soft terrain shadows. They load nearby terrain first, up to a view distance of 8 chunks (15 × 15 columns). The server and the bot's `bot_view_distance` can limit that range.

FPV blends distant terrain into the horizon. In the Overworld, clouds drift across the sky while the sun, moon, stars and shadows follow the game clock. RTS hides the sky and keeps the ground brighter at night for targeting.

### Give orders in RTS

Hover to read a block's name and coordinates. Left-click a block or entity to select it. Click **Auto** to switch to **Manual** and take control. This interrupts the current action and pauses chat responses and autonomous goals. Enabled self-preservation and self-defense can still interrupt an order.

| In Manual | Agent action |
| --- | --- |
| Right-click the ground or select **Move here** | Walk to the gold ring. The cyan line shows the pathfinder's remaining route. Click another destination to change course. |
| Right-click a player or mob, or select **Follow** | Follow that entity using the existing follow skill. |
| Select a mob and click **Attack** | Use the combat skill against that mob. Players only have **Follow**. |
| **Esc** with the scene focused, or **Stop** | Cancel the order and keep manual control. |

Ground orders disable digging, bridging and parkour. Choose a solid surface with headroom. An unreachable destination shows an error. Follow and Attack use the agent's usual skill settings.

Only one page can control an agent at a time. Other viewers see **In use** and can watch independently. Click **Manual** to return to **Auto**, switch to FPV, or close the view to stop the order and let an active goal resume. Reissue interrupted one-off tasks in Auto.

### Move the camera

| In RTS view | Action |
| --- | --- |
| **W A S D** or drag with the left or middle mouse button | Pan away from the agent |
| **Q / E** | Rotate the camera in 45° steps |
| **Mouse wheel** | Zoom in or out |
| **Space** or **Follow** | Center the camera on the agent and resume following |

Click the scene to return keyboard focus after typing. The green ring marks the agent's feet. The arrow beside its name shows its facing direction. Pan up to 88 blocks from the agent. Zooming out or waiting for terrain to load reduces the available range. Roofs and terrain can block the view. Use FPV indoors or underground. If WebGL or the world stream is unavailable, that browser falls back to a first-person JPEG preview.

## 中文说明

**MineCARTS 让你用自然语言指挥 AI 玩 Minecraft Java 版。** 它是 [Mindcraft](https://github.com/mindcraft-bots/mindcraft) 的独立维护分支，沿用上游的 Agent、技能和模型接口，新增浏览器 WebGL 第一人称画面和 RTS 俯视操控。

### 第一次游玩

1. 按[安装步骤](#install-and-run)克隆仓库并运行 `npm install`。将 `keys.example.json` 复制为 `keys.json`，填写所用服务的密钥，在 `andy.json` 里选择对应的模型。
2. 把 Java 版世界开放到局域网，端口填 `55916`。加入已有服务器时，在 `settings.js` 配置 `host`、`port` 和 `auth`。在项目目录运行 `npm start`，打开 [MindServer](http://localhost:8080)。
3. 等 Agent 进入世界，在它的卡片里发送“收集 8 个橡木原木，收集够了就原地等我”。展开 **History** 查看回复和动作，在 **Inventory** 检查进度。
4. 如果画面处于关闭状态，点击 **Show view**。用 **FPV** 看细节，切到 **RTS** 俯瞰周围。调整镜头和鼠标下令都无需调用大模型。

**从旧版升级时**，请在项目目录运行 `npm install`，重启 MindServer 并刷新页面。安装脚本会在本地生成新版 Java 1.21 的方块模型和配套贴图，修复落叶、野花、苍白橡木等显示为白色问号的问题。箱子、告示牌和铜傀儡雕像使用简化静态模型，告示牌暂不显示文字。

### 天空和视距

两种 WebGL 视角都支持抗锯齿、高分屏适配和柔和的地形阴影。地形从近到远加载，视距上限为 8 个区块（15 × 15 列），实际范围受服务器和 Agent 的 `bot_view_distance` 限制。

第一人称的远景雾会随地形加载逐渐向外推移。主世界的天空、方形日月、星空和阴影跟随游戏时间变化，方块云缓慢飘动。RTS 隐藏天空，夜间会提高地面亮度，方便选中目标。

### RTS 鼠标指挥

进入 **RTS** 后，悬停查看方块名称和坐标，左键选中方块或实体。点击底部的 **Auto** 切换到 **Manual**。接管会中断当前动作，暂停聊天回复和自主目标。已开启的自保和自卫仍可打断手动指令。

| 手动操作 | Agent 的行为 |
| --- | --- |
| 右键地面，或选中后点 **Move here** | 步行到金色圆环处，青色线条显示剩余路径。再次右键可中途改道。 |
| 右键玩家或生物，或选中后点 **Follow** | 持续跟随指定实体。 |
| 左键选中生物后点 **Attack** | 调用战斗技能。选中玩家时只提供跟随。 |
| 画面聚焦时按 **Esc**，或点 **Stop** | 停止当前指令，保留手动控制权。 |

地面移动会禁用挖掘、搭桥和跑酷。请选择头顶有空间的实心地面，无法到达时画面会提示原因。跟随和攻击沿用原有技能设置。

同一个 Agent 同时只允许一个页面接管，其他页面会显示 **In use**，仍可独立观察。点击 **Manual** 切回 **Auto**、切回第一人称或关闭视图，都会停止手动指令，允许已有的持续目标恢复。被中断的一次性任务需要重新下达。

### 镜头操作

镜头默认跟随 Agent。绿色圆环标记位置，名字旁的箭头表示朝向。按 **WASD** 或用鼠标左键、中键拖动平移，**Q / E** 每次旋转 45°，滚轮缩放，**空格** 或底部 **Follow** 让镜头重新跟随 Agent。镜头中心最远可离开 Agent 88 格，拉远镜头或地形仍在加载时可平移的范围会相应缩小。遇到屋顶或山体遮挡时可切回第一人称。浏览器回退到 JPEG 预览时仅提供第一人称画面。

## Model Customization

You can configure project details in `settings.js`. [See file.](settings.js)

You can configure the agent's name, model, and prompts in their profile like `andy.json`. The model can be specified with the `model` field, with values like `model: "gemini-2.5-pro"`. You will need the correct API key for the API provider you choose. See all supported APIs below.

<details>
<summary><strong>Supported model providers and key names</strong></summary>

| API Name | Config Variable| Docs |
|------|------|------|
| `openai` | `OPENAI_API_KEY` | [docs](https://platform.openai.com/docs/models) |
| `google` | `GEMINI_API_KEY` | [docs](https://ai.google.dev/gemini-api/docs/models/gemini) |
| `anthropic` | `ANTHROPIC_API_KEY` | [docs](https://docs.anthropic.com/claude/docs/models-overview) |
| `claude-code` (your Claude plan, through a signed in [Claude Code](https://claude.com/claude-code) CLI) | n/a | `claude-code/sonnet`, `opus`, `haiku` |
| `xai` | `XAI_API_KEY` | [docs](https://docs.x.ai/docs) |
| `deepseek` | `DEEPSEEK_API_KEY` | [docs](https://api-docs.deepseek.com/) |
| `ollama` (local) | n/a | [docs](https://ollama.com/library) |
| `qwen` | `QWEN_API_KEY` | [Intl.](https://www.alibabacloud.com/help/en/model-studio/developer-reference/use-qwen-by-calling-api)/[cn](https://help.aliyun.com/zh/model-studio/getting-started/models) |
| `mistral` | `MISTRAL_API_KEY` | [docs](https://docs.mistral.ai/getting-started/models/models_overview/) |
| `replicate` | `REPLICATE_API_KEY` | [docs](https://replicate.com/collections/language-models) |
| `groq` (not grok) | `GROQCLOUD_API_KEY` | [docs](https://console.groq.com/docs/models) |
| `huggingface` | `HUGGINGFACE_API_KEY` | [docs](https://huggingface.co/models) |
| `novita` | `NOVITA_API_KEY` | [docs](https://novita.ai/model-api/product/llm-api?utm_source=github_mindcraft&utm_medium=github_readme&utm_campaign=link) |
| `openrouter` | `OPENROUTER_API_KEY` | [docs](https://openrouter.ai/models) |
| `hyperbolic` | `HYPERBOLIC_API_KEY` | [docs](https://docs.hyperbolic.xyz/docs/getting-started) |
| `vllm` | n/a | n/a |
| `cerebras` | `CEREBRAS_API_KEY` | [docs](https://inference-docs.cerebras.ai/introduction) |
| `mercury` | `MERCURY_API_KEY` | [docs](https://www.inceptionlabs.ai/) |

</details>

For more comprehensive model configuration and syntax, see [Model Specifications](#model-specifications).

To use the upstream Andy model locally, install [Ollama](https://ollama.com/) and download the models used by the [Andy profile](profiles/andy-4.json).

```bash
ollama pull sweaterdog/andy-4:micro-q8_0
ollama pull embeddinggemma
```

## Online Servers
To connect to online servers your bot will need an official Microsoft/Minecraft account. You can use your own personal one, but will need another account if you want to connect too and play with it. To connect, change these lines in `settings.js`:
```javascript
"host": "111.222.333.444",
"port": 55920,
"auth": "microsoft",

// rest is same...
```
> [!Important]
> The bot's name in the profile.json must exactly match the Minecraft profile name! Otherwise the bot will spam talk to itself.

To use different accounts, Mindcraft will connect with the account that the Minecraft launcher is currently using. You can switch accounts in the launcher, then run `node main.js`, then switch to your main account after the bot has connected.

## MineCollab

MineCollab, the benchmark of collaborative tasks from the [paper](https://mindcraft-minecollab.github.io/index.html), is no longer part of Mindcraft. Its tasks, evaluation scripts and the `--task_path` and `--task_id` options were removed after release v0.1.4, together with the bot-to-bot conversation commands they were built on.

To run MineCollab, use [release v0.1.4](https://github.com/mindcraft-bots/mindcraft/tree/v0.1.4), which is the last one that contains it, and follow the [instructions in that release](https://github.com/mindcraft-bots/mindcraft/blob/v0.1.4/minecollab.md).

## Docker Container

If you intend to `allow_insecure_coding`, it is a good idea to run the app in a docker container to reduce risks of running unknown code. This is strongly recommended before connecting to remote servers, although still does not guarantee complete safety.

```bash
docker build -t mindcraft . && docker run --rm --add-host=host.docker.internal:host-gateway -p 8080:8080 -e SETTINGS_JSON='{"profiles":["./profiles/gemini.json"],"host":"host.docker.internal"}' --volume ./keys.json:/app/keys.json --name mindcraft mindcraft
```
or simply
```bash
docker-compose up --build
```

When running in docker, if you want the bot to join your local minecraft server, you have to use a special host address `host.docker.internal` to call your localhost from inside your docker container. Put this into your [settings.js](settings.js):

```javascript
"host": "host.docker.internal", // instead of "localhost", to join your local minecraft from inside the docker container
```

To connect to an unsupported minecraft version, you can try to use [viaproxy](services/viaproxy/README.md)

## Bot Profiles

Bot profiles are json files (such as `andy.json`) that define:

1. Bot backend LLMs to use for talking, coding, and embedding.
2. Prompts used to influence the bot's behavior.
3. Examples help the bot perform tasks.

### Model Specifications

LLM models can be specified simply as `"model": "gpt-5.4"`, or more specifically with `"{api}/{model}"`, like `"openrouter/google/gemini-2.5-pro"`. See all supported APIs [here](#model-customization).

The `model` field can be a string or an object. A model object must specify an `api`, and optionally a `model`, `url`, and additional `params`. You can also use different models/providers for chatting, coding, vision, embedding, and voice synthesis. See the example below.

```json
"model": {
  "api": "openai",
  "model": "gpt-5.4",
  "url": "https://api.openai.com/v1/",
  "params": {
    "max_tokens": 1000,
    "temperature": 1
  }
},
"code_model": {
  "api": "openai",
  "model": "gpt-5.4-mini",
  "url": "https://api.openai.com/v1/"
},
"vision_model": {
  "api": "openai",
  "model": "gpt-5.4",
  "url": "https://api.openai.com/v1/"
},
"embedding": {
  "api": "openai",
  "url": "https://api.openai.com/v1/",
  "model": "text-embedding-3-small"
},
"speak_model": "openai/tts-1/echo"
```

`model` is used for chat, `code_model` is used for newAction coding, `vision_model` is used for image interpretation, `embedding` is used to embed text for example selection, and `speak_model` is used for voice synthesis. `model` will be used by default for all other models if not specified. Not all APIs support embeddings, vision, or voice synthesis.

All apis have default models and urls, so those fields are optional. The `params` field is optional and can be used to specify additional parameters for the model. It accepts any key-value pairs supported by the api. Is not supported for embedding models.

### Embedding Models

Embedding models are used to embed and efficiently select relevant examples for conversation and coding.

Supported Embedding APIs: `openai`, `google`, `replicate`, `huggingface`, `novita`

If you try to use an unsupported model, then it will default to a simple word-overlap method. Expect reduced performance. We recommend using supported embedding APIs.

### Voice Synthesis Models

Voice synthesis models are used to narrate bot responses and specified with `speak_model`. This field is parsed differently than other models and only supports strings formatted as `"{api}/{model}/{voice}"`, like `"openai/tts-1/echo"`. We only support `openai` and `google` for voice synthesis.

### Specifying Profiles via Command Line

By default, the program uses the profiles in `settings.js`. To choose profiles for one session, run `node main.js --profiles ./andy.json ./profiles/gemini.json`.


## Contributing

For changes to the cameras, RTS controls or player interface, target the `develop` branch of [MineCARTS](https://github.com/Bite-Su/minecarts-ai). Include the Minecraft version, how to try your change and the tests you ran. Review generated code before submitting it.

### Patches

Some of the node modules that we depend on have bugs in them. To add a patch, change your local node module file and run `npx patch-package [package-name]`

### Testing

None of the testing needs a model or an API key. There are two test suites, which say whether something is broken, and the challenges, which measure how well the bots get around, collect and fight.

- `npm test` runs the unit tests in `tests/unit`. They cover logic that does not need a Minecraft world, like command parsing and how generated code is prepared for execution.
- `npm run test:agent` runs the in-world tests in `tests/agent`, in two parts. The skill tests have a bot named `skill_tester` call skills like `placeBlock` and `collectBlock` directly, then check the blocks and its inventory. The agent tests start a real agent process through `main.js`, with the scripted `mock` model in place of a language model, and talk to it through the MindServer. That covers what the others can't: commands, the conversation loop, and writing and running code.
- `npm run test:all` runs both suites.
- The challenges in `tests/challenges` score the agent code with no model: courses built for one difficulty each (pathfinding, combat, and more), and a world suite that puts 40 bots in a real survival world and counts what they collect and how often they die. They need a dedicated server with RCON, not a LAN world. `npm run challenge` runs the pathfinder courses once a server is set up. See [tests/challenges/README.md](tests/challenges/README.md).

The in-world tests need a world open to LAN with cheats enabled, on the host and port in `settings.js`. They work on a platform that the test bot builds high in the air and removes afterwards, so the terrain is left alone. By default the platform is at y=200 above where the test bot joins, and the bot says in chat where that is. Use `--at x,z` or `--y` to move it, `--filter text` to run some of the tests, and `--only skills` or `--only agent` to run one part.

To add a test, add an entry to `tests/agent/skills.tests.js` or `tests/agent/agent.tests.js`. Each test gets an empty site and helpers that use coordinates relative to its corner. An agent test can also give rules for what the mock model answers, see `src/models/mock.js`.

To message a running agent from the terminal, use `node tests/talk.js <agent> "<message>"`. A message that contains a command, like `!stats`, runs that command directly without the model, which is handy for trying out commands.

Bots use commands by ending a response with a code block labeled `command` that holds JSON, like `{"name": "collectBlocks", "params": {"type": "oak_log", "num": 10}}`. Only these blocks run, so a bot can mention a command in its message without using it. Players type commands the short way, `!collectBlocks("oak_log", 10)`, with the arguments in the order the params are listed in `src/agent/commands`.

## Credits

**MineCARTS** is maintained by [Bite-Su](https://github.com/Bite-Su). The project builds on [Mindcraft](https://github.com/mindcraft-bots/mindcraft) by Kolby Nottingham and contributors, and on [Mineflayer](https://github.com/PrismarineJS/mineflayer). The original copyright notice and [MIT license](LICENSE) apply.

Mindcraft resources · [Project blog](https://kolbynottingham.com/mindcraft/) · [Video tutorial](https://www.youtube.com/watch?v=gRotoL8P8D8) · [Discord](https://discord.gg/mp73p35dzC) · [MineCollab](#minecollab)

### Mindcraft development team

Thanks to the original team, including [@MaxRobinsonTheGreat](https://github.com/MaxRobinsonTheGreat), [@kolbytn](https://github.com/kolbytn), [@icwhite](https://github.com/icwhite), [@Sweaterdog](https://github.com/Sweaterdog), [@Ninot1Quyi](https://github.com/Ninot1Quyi), [@riqvip](https://github.com/riqvip), [@uukelele](https://github.com/uukelele), [@mrelmida](https://github.com/mrelmida)


### Mindcraft research

The upstream team describes Mindcraft in [Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning](https://arxiv.org/abs/2504.17950). If you build on their research, please cite the original paper.

```
@article{mindcraft2025,
  title = {Collaborating Action by Action: A Multi-agent LLM Framework for Embodied Reasoning},
  author = {White*, Isadora and Nottingham*, Kolby and Maniar, Ayush and Robinson, Max and Lillemark, Hansen and Maheshwari, Mehul and Qin, Lianhui and Ammanabrolu, Prithviraj},
  journal = {arXiv preprint arXiv:2504.17950},
  year = {2025},
  url = {https://arxiv.org/abs/2504.17950},
}
```

### Mindcraft contributors

Thanks to everyone who has submitted issues on and off Github, made suggestions, and generally helped make this a better project.

![Mindcraft contributors](https://contrib.rocks/image?repo=mindcraft-bots/mindcraft)
