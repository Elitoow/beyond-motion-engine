# PORT-03 — Qualificação Final do Áudio

## Dependência: resolvida

O PORT-02 real foi encontrado em
`PME_PORT02_Visual_Convergence_Handoff.zip` — 109 entradas,
com `PORT02_CONTRACT.md`, `examples/meeting.json`, `fixtures/meeting-events.json`,
`projects/future_audio_timeline.original.json` e as 1 831 comparações de pixels em
`fixtures/`.

Não é uma recriação: é o pacote do Delta.

## O que o contrato real diz — e por que muda o resultado

`projects/future_audio_timeline.original.json`:

```json
{ "status": "EDITORIAL_REFERENCE_ONLY_NO_AUDIO", "frames": 576,
  "samplesPerChannel": 1152000, "samplesPerFrame": 2000 }
```

E cada evento traz a sua própria fonte:

> `"authorial action boundary"` · `"editorial timeline; not a sound cue"` ·
> `"first sampled frame at or after operator phase knot; **not physical impact**"`

O `PORT02_CONTRACT.md` é explícito: *"This is an editorial contract, not contact forces
or sound generation. No physical foley inference."*

**O PORT-02 não fornece um único contacto físico.** `meeting-events.json` tem 4
`actionStarts` (walk/walk/idle/idle) e 2 `cameraEvents`, e `status: EDITORIAL_ONLY_NO_AUDIO`.

Mapear uma fronteira de ação para um passo seria inventar um contacto que o motor não
reportou. O adaptador `portable/port02.js` **recusa-se a fabricá-los** — há uma asserção
que falha se algum evento `contact` aparecer. Só uma autorização explícita do autor
(`endorse`) acrescenta som.

Isto cumpre "Contatos físicos somente quando efetivamente fornecidos pelo motor": o motor
não fornece nenhum, portanto não há nenhum.

## Divergência Node ↔ navegador: quantificada

Método: o Node escreve os stems em float32 planar; o navegador busca-os, compara com o seu
próprio render e reporta. A comparação acontece onde os dois sinais existem.

| stem | amostras diferentes | % | 1º índice | erro máx. abs. | RMSE | Δpico | Δgated |
|---|---|---|---|---|---|---|---|
| meeting_music | **0** | 0 % | — | 0 | 0 | 0,000000 | 0,000010 |
| meeting_effects | **0** | 0 % | — | 0 | 0 | −0,000032 | −0,000027 |
| meeting_master | **0** | 0 % | — | 0 | 0 | −0,000008 | −0,000018 |
| tamanho_music | **92 305** | **4,006293 %** | **330 772** (frame 165) | **0,014230776** | **2,864e−4** | 0,000000 | −0,002389 |
| tamanho_effects | **0** | 0 % | — | 0 | 0 | 0,000028 | −0,000016 |
| tamanho_master | 92 305 | 4,006293 % | 330 772 | 0,014230776 | 2,864e−4 | 0,000040 | −0,001089 |

**Determinismo no mesmo ambiente:** ambos os exemplos renderizados duas vezes no
navegador — 0 amostras diferentes, erro 0. É determinístico.

### O que isto estabelece

1. **Os efeitos são byte-idênticos** nos dois exemplos. A colocação de eventos e o mixer
   não divergem.
2. **O Meeting é byte-idêntico em tudo.**
3. **A divergência está inteiramente na etapa de música**, e o master herda-a exatamente
   (mesmo número de amostras, mesmo primeiro índice, mesmo erro máximo) — o que confirma
   que a soma e a exportação não acrescentam nada.
4. Começa no **frame 165**, não no início. Não é um erro sistemático de arranque.
5. Δpico e Δgated são **desprezáveis** (≤0,0024 dB).

### Não presumo que seja ponto flutuante

O erro absoluto máximo é **0,0142**, num sinal cujo pico é da ordem de 0,1. Isso é ~14 %
da amplitude de pico — **três ordens de grandeza acima de um ULP de float32**. Um
problema de vírgula flutuante produziria ~1e−7, não 1e−2.

A hipótese principal, e **não provada**: `instrumentSounds` devolve as amostras numa ordem
que depende de como o banco é enumerado. Node enumera o diretório; o navegador lê o
manifesto. O `sort` por MIDI é estável, portanto empates de MIDI mantêm a ordem de
inserção — e uma nota que empata escolhe uma amostra diferente. É a mesma classe de defeito
que a ART-A01.4 encontrou nos dois manifestos do FoleyBank.

O Meeting não exercita o empate; o Tamanho, com mais notas, sim, a partir do frame 165.
**Fica como hipótese declarada, não como conclusão.** O próximo passo é instrumentar
`instrumentSounds` nos dois ambientes e comparar a ordem devolvida.

## Adaptação dos contratos

`portable/port02.js` valida as constantes do PORT-02 (24/48 000/2000/`frames*2000`) e
separa `actionStarts`, `editorial` e `cameraEvents` — os três viram `editorial` e nenhum
produz som. `cameraEvents` nunca é evento sonoro, como o contrato manda.

## Pendências anteriores — preservadas

Não foram resolvidas por esta etapa, e não as declaro como tal:

- **anomalia de onset** — 9 a 34 ms, causa não estabelecida
- **nivelamento LUMA** — B 1,67 dB abaixo de A e C pelo ceiling de pico
- **true peak** — `traffic_sign` a +0,01 dBTP

## Limitações

- **O `PME_PORTABLE_P01_Audiovisual_Candidate.zip` não foi montado.** Os dois motores
  estão funcionais e o PORT-02 está no workspace, mas a distribuição única com o catálogo
  de capacidades e as instruções não foi produzida nesta etapa.
- A distribuição criativa (autor cria personagens, câmera, movimentos na interface) **não
  foi construída** — o motor visual do PORT-02 é Python (`portable/api.py`), não JS, e
  não o integrei numa ferramenta única.
- Divergência de 24 s: quantificada, localizada, **não corrigida**.
- Nada foi ouvido.
