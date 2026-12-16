# Natural Motion P0.2
Versão experimental aditiva: os arquivos históricos são mantidos intactos. Use o runtime completo ou o pacote visual mínimo.
## Execução local
Instale Python, Pillow, playwright, jsonschema e FFmpeg; instale Chromium ou defina CHROMIUM_PATH para seu executável. Não exige rede durante renderização. 
```
python natural/natural.py validate natural/projects/A.json
python natural/natural.py produce natural/projects/A.json --out result
python natural/test_natural.py tests-result
```
Cinco experimentos de 4s a 24 FPS. Comparativos: esquerda P0.1, direita P0.2. Os JSON `*-baseline` são executados pelo `acting/acting.py` original. Use `python acting/acting.py produce natural/projects/A-baseline.json --out old`.
O relatório `metrics.json` no Evidence usa pixels lógicos, calculados a partir dos endpoints efetivamente resolvidos pelo IK de desenho, e não dos alvos solicitados. Apoio candidato definido pelo planejador de passos; apoio antigo inferido pela altura nominal do pé. A segunda diferença discreta dos endpoints/juntas indica aceleração aparente, não força nem jerk físico. Renderização interna 1280×720, saída 640×360; câmera idêntica nos pares, zoom 1.4. 
