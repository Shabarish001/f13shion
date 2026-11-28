# f13shion

Prueba de la API Espresso (F13 Big Berlin Hack) en el proceso de diseño de una camisa.

- `proceso-camisa.html` — informe: las etapas de 0 a 100 %, qué aporta Espresso en cada una y los mocks.
- `mocks/` — `prompts.json` (las 22 peticiones), `generate.py` (cliente sin dependencias, máx. 2 peticiones/s), `svg/` resultados, `results.json` tiempos.
- `patterns/shirt_pattern.py` — patronaje paramétrico: medidas → 9 piezas a escala 1:1 con margen de costura, hilo y piquetes, escalado XS–XL y marcada sobre tela de 150 cm (`patterns/out/`).

```bash
ESPRESSO_API_KEY=... python3 mocks/generate.py          # todas, o: generate.py 02-sketch
python3 patterns/shirt_pattern.py
```

Conclusión: Espresso sirve para comunicar el diseño (bocetos con piezas nombradas en 55 idiomas, foto realista, diagramas, gráficos, mapas). No sirve para los patrones, que necesitan geometría exacta y salen del script.
