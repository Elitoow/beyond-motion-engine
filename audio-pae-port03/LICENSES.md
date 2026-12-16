# Licenças e Procedência — PAE 0.1

## Política

Todo material distribuído no SoundBank é **CC0 1.0 Universal** ou **domínio
público**. Não há assets CC BY-NC, CC BY-ND, licença desconhecida ou material
cuja redistribuição isolada seja proibida.

A licença de um repositório agregador não foi presumida como válida para cada
sample individualmente. Para cada fonte, a licença foi lida no texto original
do pack (arquivo `LICENSE`, readme do pacote ou post do autor), e o texto
correspondente é mantido no repositório de origem em `licenses/<pack>/`.

## Fontes

### 1. free-sfx-library

- Repositório: https://github.com/Robj1925/free-sfx-library
- Licença: CC0-1.0 (por pack; textos arquivados em `licenses/<source>/`)
- Packs utilizados: `plinkfx` (Maximilian Feix), `sfx-kit` (Wyzowl)
- Conteúdo: efeitos pontuais, passos, portas, materiais, natureza, cinema

### 2. VSCO-2-CE (Versilian Studios Community Edition)

- Repositório: https://github.com/sgossner/VSCO-2-CE
- Licença: CC0-1.0
- Autoria: Versilian Studios LLC; Upright Piano e Organ gravados por Simon
  Dalzell (Ivy Audio)
- Conteúdo: instrumentos multiamostrados (piano, violoncelo, violino, harpa,
  flauta, órgão, percussão)
- Observação: `Keys/Upright Piano/MappingChart.txt` foi usado como fonte
  autoritativa do mapeamento de altura do piano (`midi = 21 + 2n`).

## O que foi modificado

Cada arquivo preparado passou pelo pipeline em `tools/prepare/pae_prepare.py`.
As transformações registradas por arquivo em `soundbank/work/prepare_report.json`
são:

| transformação | aplicada |
|---|---|
| remoção de DC offset | sim, em todos |
| corte de silêncio digital nas bordas | sim, em efeitos curtos |
| resampling para 48 kHz | sim, quando necessário (resample_poly) |
| fades de borda | sim (2 ms entrada / 12 ms saída; 10 ms em loops) |
| normalização por papel | sim, alvo por categoria (−18 a −22 dB RMS), **não** um valor global |
| limite de cauda | instrumentos 5 s, ambiências 30 s |
| conversão para WAV PCM 16-bit | sim (masters) |
| cópia web MP3 128 kbps | sim (`soundbank/web/`) |

Nenhuma redução de ruído agressiva foi aplicada. Nenhum original foi apagado:
os bytes adquiridos permanecem em `soundbank/raw/`.

## Verificação

- Cada arquivo registra SHA-256 em `soundbank/acquisition.json` (origem) e
  `soundbank/work/prepare_report.json` (preparado).
- `core/test/assets.test.mjs` verifica automaticamente: licença permitida,
  presença de autor/fonte/página, existência, decodificação, taxa de
  amostragem, canais, NaN/Inf, clipping, silêncio total e duplicatas exatas.

## Assets sintéticos

Camadas geradas pelo projeto (rumor urbano, tom de sala, ar, zumbido de
máquina) são marcadas `source_type: "synthetic"` e produzidas por
`core/src/synth/beds.js`. Elas não são apresentadas como gravações.

## Atribuição

CC0 não exige atribuição. Ainda assim, a atribuição é fornecida nesta página e
em cada entrada do manifesto, porque procedência verificável é mais útil do que
permissão anônima.
