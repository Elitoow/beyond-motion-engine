# PME Traffic Sign P0.2 — Natural Motion
Autoria offline: crie JSON `PME-Natural/0.2`. Aplique apenas as ações abaixo. Não escreva articulações.
- `idle`, `walk`, `run`, `sit_stand`, `lift_box`, `push_resistant`.
- Timeline de 1–30 s inteiros, 24 FPS, ações contíguas de start/end; posições em pixels lógicos, chão padrão 276. Paletas: black-white, white-black, yellow-black. 
- `walk/run` exigem `to` na direção de `face` (1 direita, -1 esquerda). Distância 12–240; duração >=1,6 s e restrições de velocidade no validador. Use 2,5–4 s; não troque face durante a ação. `idle` não usa `to`.
- Ações de interação exigem `target` (ID do objeto), duração >=3 s, objeto estático no chão. Domínio testado: face=1. Cadeira x=ator-14, escala=.75; caixa para pegar x=ator+26, escala=.65; caixa para empurrar x=ator+36, escala=1.5. Não anime o objeto manualmente. `lift_box` termina com a caixa nas mãos e deve terminar a timeline. Uma interação por objeto. Sem simulação de força, colisão ou peso físico.
- `camera`: zoom até 1.4, centerX/centerY. Não há áudio novo no schema; os testes são mudos. Recursos antigos continuam na distribuição completa.
- Execute `python natural/natural.py validate natural/projects/A.json`; `preview`; `produce ... --out saida`; `render ... --start 0 --end 24`; `export ...`. `render` valida checkpoints existentes. Para recuperar um frame corrompido, preserve o log e exclua o PNG e seu JSON juntos antes de rerenderizar. Não edite recibos.
- Python com Pillow, playwright, jsonschema, Chromium e FFmpeg. Defina CHROMIUM_PATH se necessário. 
Exemplo mínimo (variação, não um desafio independente):
```json
{"version":"PME-Natural/0.2","title":"Passagem","seconds":4,"palette":"black-white","actors":[{"id":"p","x":220,"actions":[{"start":0,"end":4,"type":"walk","to":360}]}],"camera":{"zoom":1.4,"centerX":290,"centerY":225}}
```
O schema é restrito. Não use emoções, expressões faciais, novos estilos ou ações não listadas nesta extensão.
