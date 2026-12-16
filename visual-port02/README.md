# ART-04.1 — Cinematic Camera Motion

Candidata experimental para avaliação humana. A Natural Motion P0.2.1 aprovada está preservada byte a byte; esta é uma extensão de câmera, não P0.3.

A: filme ART-04 original intacto (Evidence Pack).
B: todas as mudanças de câmera do filme foram convertidas em aproximações/afastamentos suaves de 1,5 a 2 s. A mudança de orientação do ator no frame 288 ainda é um corte narrativo.
C: plano geral estático, aproximação suave, acompanhamento horizontal do par, retorno ao geral, corte intencional no frame 288, aproximação estática e afastamento suave para o desfecho. 
Ambas as revisões têm zoom mais moderado que o original para preservar personagens e objetos.

## Executar (offline)
Requer Python 3, Pillow, Playwright, jsonschema, Chromium e FFmpeg. Em Windows configure CHROMIUM_PATH para o executável. Execute a partir da raiz do ZIP extraído:

```
python runtime/cinematic/film.py validate projects/film.timeline.json projects/camera-C.json --out render-C
python runtime/cinematic/film.py produce projects/film.timeline.json projects/camera-C.json --out render-C --mp4 C-camera.mp4 --jobs 2
python runtime/cinematic/test_camera.py .
python runtime/natural021/qualify.py historical-tests
```

Reexecute `produce` para retomar checkpoints. Assinaturas diferentes ou arquivos adulterados são rejeitados; usar nova pasta quando mudar o projeto. A exportação não sintetiza áudio.
`python runtime/cinematic/analyze.py projects/film.timeline.json projects/camera-C.json` avalia limites conservadores da geometria da cena atual.

O arquivo camera.schema.json descreve a estrutura, e camera.validate() verifica as relações temporais e os limites adicionais.
O contrato programável para Beta está em runtime/cinematic/PORT_CONTRACT.md.
Os projetos de atuação originais e a timeline do ART-04 estão intactos. Os novos arquivos camera-*.json controlam exclusivamente a projeção.
O arquivo future_audio_timeline.original.json é byte a byte o original; av-events-A/B/C.json separam os eventos de ação dos novos movimentos de câmera e preservam os marcadores históricos.
