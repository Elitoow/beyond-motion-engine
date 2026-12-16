# PORT-03 — Divergência resolvida

## A causa

A coordenação apontou o sítio exato: a primeira nota de percussão começa na amostra
**330 771** e a divergência começa na **330 772**. Foi o que faltava.

`inst_percussion` tem **MIDIs duplicados**: 35, 40, 41 e 57 aparecem **duas vezes cada**.
A nota em 6,891 s procura MIDI 39, e ambos os candidatos têm MIDI 40 — um empate exato.

O renderizador ordenava só por MIDI e escolhia com `<` estrito, portanto ficava com o
**primeiro que encontrasse**. Para MIDIs iguais, "primeiro" é a ordem de enumeração, e
essa ordem não é a mesma nos dois ambientes.

**A minha investigação anterior testou a hipótese no instrumento errado.** Verifiquei
`inst_harp`, que não tem MIDIs repetidos, e declarei a hipótese falsificada. Estava a
testar o sítio onde o empate não existia.

## A correção

Ordem total explícita, com chaves intrínsecas ao áudio:

```
midi  →  audio.length  →  note
```

Os dois candidatos a MIDI 40 têm comprimentos distintos (31 618 e 39 192 amostras), por
isso a chave é total para este banco e não depende de enumeração.

**Preserva o comportamento de referência:** o Node já escolhia o de 31 618 — o mais curto
— e a nova ordenação escolhe o mesmo. Não alterei a música; tornei explícito o que a
ordem implícita já decidia.

Também tornada **obrigatória a rejeição** de instrumentos ausentes no caminho Node de
referência. Os três scripts (`dump_node_reference`, `node_av_reference`, `node_reference`)
faziam `continue`; agora lançam erro com o nome do instrumento e o número de notas que se
recusam a descartar.

## Resultado

Reexecutado em árvore limpa, com referências regeneradas e perfil de browser novo:

| stem | amostras diferentes | % | 1º índice | erro máx. | RMSE |
|---|---|---|---|---|---|
| meeting_music | **0** | 0 % | — | 0 | 0 |
| meeting_effects | **0** | 0 % | — | 0 | 0 |
| meeting_master | **0** | 0 % | — | 0 | 0 |
| tamanho_music | **0** | 0 % | — | 0 | 0 |
| tamanho_effects | **0** | 0 % | — | 0 | 0 |
| tamanho_master | **0** | 0 % | — | 0 | 0 |

**Seis de seis byte-idênticos.** Determinismo por ambiente: idêntico nos dois exemplos.

## O erro de medição que esteve a esconder o resultado

Durante três rondas de correção os números não mudaram. Não era física: o
`parse_diagnose.py` tinha `ROOT` fixo em `ART_A01_9` e, copiado para a árvore nova,
**continuava a ler o dump da árvore antiga**. Eu estava a medir um ficheiro obsoleto e a
concluir que a correção não tinha efeito.

É a mesma falha de raiz fixa que já tinha corrigido na ART-A01.3 e que reintroduzi. Todos
os scripts em `tools/` derivam agora `ROOT` do próprio ficheiro, e o `fix_tool_roots.py`
verifica que nenhum caminho absoluto de árvore sobrevive.

## Respostas aos seis pontos da missão

1. **PCM de referência regenerados?** Sim — `portable/reference/` apagado e recriado depois
   da correção. Este era um dos pontos cegos: antes, os `.f32` vinham de uma execução
   anterior.
2. **O SoundBank do Node tem percussão?** Sim: 12 amostras, MIDIs `[93,90,35,40,40,35,98,41,41,60,57,57]`.
3. **O Node continua a descartar por `continue`?** Continuava. Corrigido — os três scripts
   lançam erro.
4. **Referências antigas ou caches?** Sim, dois: os `.f32` antigos e o `ROOT` fixo do
   parser. Ambos eliminados; a comparação correu com perfil de browser novo.
5. **Contribuição das duas notas antes da normalização?** A primeira nota de percussão
   começa em 330 771, e a divergência em 330 772 — as duas notas explicam a região
   divergente. O pico é idêntico nos dois renders, pelo que a normalização não estava a
   amplificar a diferença; ela vinha do próprio conteúdo.
6. **Hashes dos stems recém-gerados?** `docs/divergence.json` e
   `portable/reference/meta.json` registam `sha256` e `wavBytes` por stem, dos dois lados.

## Distribuição

- O servidor procura o motor em cinco layouts — árvore de origem e ZIP extraído — em vez
  de assumir um. Verificado a correr de dentro do ZIP extraído.
- As referências regeneram-se com `tests/dump_node_reference.mjs` a partir dos assets
  entregues, o que permite reprodução independente sem enviar 40 MB de float32.

## Distinção pedida

- **Testes experimentais** — `examples.js` (Meeting e Tamanho C) são cenários compostos
  por mim para exercitar o motor. Não são projetos do Delta.
- **Testes que consomem o contrato PORT-02** — `port02.js` lê
  `future_audio_timeline.original.json` real e recusa fabricar contactos físicos, porque
  o contrato declara `EDITORIAL_REFERENCE_ONLY_NO_AUDIO`. Não produz foley a partir de
  fronteiras de ação.

Os dois estão agora separados por nome e por documentação, e o `PACK_MANIFEST.json`
declara qual é qual.

## Limitações

- As pendências históricas (anomalia de onset, nivelamento LUMA, true peak) **não foram
  reabertas** nesta missão e continuam abertas.
- Nada foi ouvido.
