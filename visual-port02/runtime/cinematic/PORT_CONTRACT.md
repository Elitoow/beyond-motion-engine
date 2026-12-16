# ART-04.1 — PME-Camera/0.1, handoff Beta

Extensão aditiva ao runtime Natural Motion P0.2.1, não uma nova versão corporal. 
O ponto de integração é a projeção da raiz de cena antes do Miniature. Não modificar person(), objectnodes(), MotionBank ou os comandos filhos. O compilador Python aprovado continua sendo a referência; não há porte JavaScript executado neste pacote.

## Relógio
24 FPS, índice global inteiro `g`; frame local `i = g - offset`, `offset = globalStart - localStart`. Segmentos [start,end) contíguos. Frame `end` pertence ao próximo segmento. A duração do movimento é `(end-start)/24`. No final de um segmento move, o próximo segmento usa o destino exato. Não há relógio de parede, deltas acumulados, filtro causal nem dependência da ordem de renderização.

## Projeção
Espaço lógico 640x360, Y para baixo. A câmera fornece zoom, centerX e centerY; limites históricos 0.75..1.4, 160..480, 100..260. Transformação da raiz para o canvas interno 1280x720:
`x=640-2*zoom*centerX`, `y=360-2*zoom*centerY`, `sx=sy=2*zoom`.
As entidades são compiladas com o frame local original, antes de projetar.

## Operadores
- hold: câmera constante.
- cut: salto intencional na fronteira, seguido de câmera constante no segmento.
- move: interpolação dos três parâmetros de camera a to, `u=(g-start)/(end-start)`. `linear=u`, `smoothstep=u*u*(3-2*u)`, `smootherstep=u^3*(u*(6*u-15)+10)`, u limitado a [0,1].
- follow: acompanhamento horizontal de média das raízes de atores pelo `id`, não do centro visual da silhueta. `x=mean(targets)+offsetX`; `d=clamp(x-centerX,-maxOffset,maxOffset)`; `w=smootherstep(min((g-start)/blendFrames,(end-g)/blendFrames))`; `centerX += d*w`. Sem alteração de zoom e Y nesse operador. `maxOffset` padrão 30, offsetX=0, blendFrames=12. O envelope retorna à câmera-base no final. Um alvo inexistente é erro. O clamp é uma limitação deliberada, não um solver cinematográfico universal.

A transição entre segmentos exige igualdade das câmeras de fronteira, exceto quando o próximo modo é cut. O modo follow volta à base. Validação de intervalos e domínio é obrigatória.

## API Python
`camera.validate(track, frames)`, `camera.sample(track, globalFrame, targets={id:x})`, `camera.snapshot(q, localFrame, track, globalFrame)` e `camera.render(project,out,indices,track,offset)`. `film.prepare()` valida mapeamento; `film.py` oferece validate/render/export/produce. O módulo patcha temporariamente a projeção no runtime original, com restauração; não é thread-safe dentro de um processo, usar processos independentes. Checkpoint vincula hash do projeto, runtime, extensão, track e offset. 
Não existe integração real com PORT-01.2 nesta entrega.

## Fixtures
`projects/camera-A/B/C.json`, `projects/film.timeline.json`, `projects/av-events-*.json`, ledgers B e C no Evidence Pack. Cada ledger possui câmera amostrada, frame absoluto/local, sample e hash do PNG. Preservar os limites de projeção e utilizar os mesmos dados numéricos para futura equivalência JS. Os eventos de ação originais foram preservados; marcadores editoriais de cortes históricos estão separados dos modos de câmera realmente utilizados.
