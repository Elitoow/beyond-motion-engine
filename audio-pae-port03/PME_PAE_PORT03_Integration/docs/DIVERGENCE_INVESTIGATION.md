# PORT-03 — Investigação da divergência musical

## Resultado em uma linha

A hipótese de empate na ordenação MIDI foi **falsificada**. Os dois ambientes enumeram,
selecionam e descodificam as amostras de forma **idêntica**. A causa da divergência
continua **não identificada**.

## O que foi registado

### Identidade e hash de cada amostra instrumental

`inst_harp` — 10 amostras, hashes planares float32:

| ordem | nota | midi | amostras | sha256 (16) |
|---|---|---|---|---|
| 0 | F2 | 41 | 240 000 | `90e8bd435fa24e0b` |
| 1 | A2 | 45 | 240 000 | `f6318b66959cfb73` |
| 2 | E3 | 52 | 240 000 | `5b4e5c1570fb974e` |
| 3 | B3 | 59 | 240 000 | `af5408bcbfffa5e2` |
| 4 | D4 | 62 | 240 000 | `745dcc6be6950756` |
| 5 | C5 | 72 | 240 000 | `04f7451ea84f76da` |
| 6 | D6 | 86 | 17 900 | `0f014cce6ce933b3` |
| 7 | F6 | 89 | 23 558 | `618fa020a5a2aa96` |
| 8 | A6 | 93 | 20 536 | `241d3c2855c66ff1` |
| 9 | B6 | 95 | 10 284 | `d587a9898640e848` |

**Node e navegador: os dez hashes e comprimentos são iguais.**

### Ordem de enumeração

`instrumentSounds` devolve, nos dois ambientes, por **MIDI ascendente**:

```
F2, A2, E3, B3, D4, C5, D6, F6, A6, B6
```

O manifesto lista-os noutra ordem (A2, A6, B3, B6, C5, D4, D6, E3, F2, F6). A ordenação
por MIDI normaliza a diferença — é por isso que a ordem de entrada não pode afetar a
seleção.

### Seleção, incluindo os empates

Empates de **distância** existem (não de MIDI): alvos 43, 67, 79, 91, 94.

| alvo | Node | navegador | igual |
|---|---|---|---|
| 43 | F2 | F2 | sim |
| 67 | D4 | D4 | sim |
| 79 | C5 | C5 | sim |
| 91 | F6 | F6 | sim |
| 94 | A6 | A6 | sim |

Nos cinco, ambos escolhem o MIDI mais baixo — consequência de ordenar e usar `<` estrito.

### Teste por inversão da ordem

A inversão não altera o resultado: `[...samples].sort(por midi)` produce a mesma
sequência para qualquer ordem de entrada, porque não há MIDIs repetidos. A experiência
confirma o que a estrutura já implicava.

## O defeito real que a investigação encontrou

O banco portátil continha **apenas `inst_harp`**, e o compositor escreve para
`inst_percussion` no Tamanho C. O renderizador fazia `continue` e **descartava as notas
em silêncio** — a classe de falha que este projeto tem vindo a eliminar.

Corrigido em dois sítios:

1. `build_portable.py` passa a incluir `inst_percussion` (8,92 MB no total).
2. `pae.js` **recusa-se a renderizar** quando o compositor escreveu para um instrumento
   que não está no banco, em vez de saltar as notas.

**Mas não era a causa.** Reexecutada a comparação depois da correção, os números são
**exatamente os mesmos**: 92 305 amostras, 4,006293 %, primeiro índice 330 772, erro
máximo 0,014230776. Isso mostra que aquelas duas notas de percussão não contribuem com
áudio nenhum no render de referência — provavelmente caem fora da janela ou a amostra é
silenciosa. O sintoma não mudou porque o defeito não era esse.

## Estado da divergência

| medida | valor |
|---|---|
| stems idênticos | Meeting (música, efeitos, master), Tamanho efeitos |
| stem divergente | **Tamanho música** (e o master, que a herda) |
| amostras diferentes | 92 305 |
| percentagem | 4,006293 % |
| primeiro índice | 330 772 (frame 165) |
| erro absoluto máximo | 0,014230776 |
| RMSE | 2,864e−4 |
| Δpico | 0,000040 dB |
| Δgated | −0,001089 dB |
| determinismo por ambiente | idêntico (0 amostras) |

## O que isto exclui — e o que resta

Excluído com dados: identidade das amostras, ordem de enumeração, seleção em empates,
lista de notas do compositor (idêntica nos dois), colocação de eventos, mixer, exportação.

Resta o **cálculo por nota**: `pitchShift` e o envelope. E há uma razão para duvidar da
explicação de vírgula flutuante: o erro máximo é ~14 % da amplitude de pico, três ordens
de grandeza acima de um ULP de float32. Um ULP não produz 0,0142.

**Não sei a causa. Não a vou declarar provável sem a demonstrar.** O passo seguinte é
instrumentar `pitchShift` por nota e comparar o buffer deslocado, nota a nota, a partir da
nota que cobre a amostra 330 772.

## Limitações

- Causa da divergência **não identificada**; hipótese testada e falsificada.
- O ZIP atualizado do PAE PORT03 com `port02.js`, runtime, bancos, WAVs, API, testes e
  manifestos **não foi montado** nesta etapa.
- Pendências anteriores (onset, nivelamento LUMA, true peak) preservadas e abertas.
- Nada foi ouvido.
