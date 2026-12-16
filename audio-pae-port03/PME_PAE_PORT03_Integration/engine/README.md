# PAE Portable — P0.0

O motor do PAVI Audio Engine a correr no navegador. Não é uma reimplementação: é o mesmo
código, com as costuras de sistema de ficheiros substituídas por `fetch`.

## Como correr

```
node tools/portable/serve_portable.js 8700
```

Abrir `http://127.0.0.1:8700/workbench.html`.

Um servidor é obrigatório, não opcional: o runtime são módulos ES e vai buscar os bancos
por HTTP, e `file://` bloqueia ambos. Abrir o HTML com duplo clique falha.

## API

```js
import { createEngine, play, measure } from "./pae.js";

const engine = await createEngine({ assetsUrl: "./assets" });

const music = engine.renderMusic({
  seconds: 3, instrument: "inst_harp", intensity: 0.45, seed: 2024, targetPeakDb: -18,
});

const { bus, placed, silenced, refused } = engine.renderEvents([
  { objectId: "hero", action: "body_land", frame: 24, material: "grass",
    intensity: 0.5, speed: 0.5, position: { x: 0, distance: 0.3 },
    intent: "essential" },
], { seconds: 3 });

const master = engine.mix([music, bus], 3);
const bytes = engine.exportWav(master, { bitDepth: 24 });   // Uint8Array

const ctx = new AudioContext({ sampleRate: 48000 });
play(ctx, master);                                           // devolve uma função de paragem
```

### `createEngine({ assetsUrl, onProgress })`

Vai buscar o manifesto do SoundBank e **todos** os ficheiros que ele referencia, mais o
`FoleyBank01.json`. Resolve quando tudo está em memória.

Isso é deliberado: o `SoundBank` do motor recebe um `readFile` **síncrono**, porque o
mixer e o compositor o chamam a meio de um render e não podem esperar. Fazer todo o I/O
antes do render mantém o caminho de render síncrono e determinístico — um render que
pudesse esperar a meio teria um tempo que depende da rede, que é o oposto de um SyncClock.

### `renderMusic(opts)`

Passa pelo compositor original. Devolve um `AudioBuffer` do motor.

### `renderEvents(events, opts)`

Resolve eventos pela camada de contrato de movimento e coloca-os numa bus.

`intent: "silent"` devolve sucesso **sem som**. Não é falha: é o contrato a dizer que este
momento não deve soar.

### `mix(buffers, seconds)`

Soma. É o mesmo mixer do Node, não um caminho separado para o browser.

### `exportWav(buf, opts)`

O mesmo codificador. 16, 24 ou 32-bit float.

## O que é portátil e o que não é

Auditoria: de 49 módulos, **44 são copiados byte a byte**. Três são remendados numa
costura e dois são substituídos.

| ficheiro | alteração |
|---|---|
| `soundbank/soundbank.js` | `node:path` `sep` → `/` |
| `core/wav.js` | `randomUUID` removido (não usado); `Buffer.from` → `Uint8Array` |
| `soundscape/field-bed.js` | imports de `fs`/`path`/`url` removidos; `loadFieldBank` passa a receber manifesto e leitor por injeção. O DSP da distância e da reverberação está intacto. |
| `soundbank/loader.js` | substituído: versão `fetch` |
| `asset/resolver.js` | não viaja: ferramenta Node que nenhum módulo de runtime importa |

`tools/portable/build_portable.py` reconstrói isto e **verifica que os 44 ficheiros não
tocados são byte-idênticos ao original**.

## WebAudio e OfflineAudioContext

O WebAudio só **reproduz**: recebe o buffer que o motor produziu e escreve-o num
`AudioBufferSourceNode`. Não entra no caminho de render.

Um grafo `OfflineAudioContext` tornaria o DSP do browser parte do resultado, e nesse
momento o render do browser nunca poderia ser comparado ao do Node. Aqui os dois produzem
os mesmos bytes porque correm o mesmo código — verificado em
`docs/portable_equivalence.json`.

## Testes

```
node tools/portable/serve_portable.js 8700
chrome --headless=new --virtual-time-budget=60000 --dump-dom \
  http://127.0.0.1:8700/test.html > docs/browser_test_dump.html
python tools/portable/parse_browser_result.py
node tools/portable/node_reference.mjs
python tools/portable/compare_equivalence.py
```

`test.html` verifica no navegador: música renderizada, eventos colocados, mistura,
silêncio intencional, determinismo entre execuções, e cabeçalho WAV válido.

## Limitações

- **Sem camas de campo.** A edição portátil não inclui FieldBank; `loadFieldBank` recebe
  os dados por injeção e o demo não as usa. O DSP que as processa está incluído.
- **Sem ActingBank.** A interface de eventos preparada é a do contrato de movimento.
- **Bancos mínimos.** Um instrumento e quatro entradas de foley, por decisão da missão.
- **Nada foi ouvido.** A equivalência é de bytes, não de julgamento estético.
