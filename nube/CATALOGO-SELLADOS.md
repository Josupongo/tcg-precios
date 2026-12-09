# Catálogo de productos sellados (ETB, blisters, bundles, displays…)

La búsqueda de **Productos sellados** lee el archivo `data/sealed.json`. Se genera con `tools/build-sealed.py`
a partir de los datos públicos de TCGplayer (copiados en tcgcsv.com), en **USD**, y se convierte a euros con el cambio del día
(frankfurter.dev, tipos del BCE). Incluye el catálogo **inglés** y el **japonés** de TCGplayer (los nombres están en inglés). No hay catálogo en español, francés, alemán, etc.: para esos idiomas la app enseña el precio inglés como referencia y tú pones el valor real. La app traduce términos como ETB, UPC, bundle, display o el nombre de la colección en español.
Cada producto sale una sola vez, con sus **ediciones** dentro (Normal, Pokémon Center, Sam's Club, Dollar General…). Se omiten las cartas sueltas, las "Code Card" y las cajas de cartón ("Case").

## Límites que debes conocer
- Es el precio de **TCGplayer (EE. UU.)** y del producto **en inglés**. En Europa, o en producto en español, el precio real en Cardmarket puede ser distinto.
- Las preventas (colecciones que aún no han salido) traen precios inflados o provisionales. La app lo avisa.
- No he comprobado las condiciones de uso de TCGplayer ni de tcgcsv.com para reutilizar estos datos en una app pública. Para uso personal o de un grupo pequeño es poco problema; antes de abrirla al público hay que revisarlo.

## Subir el catálogo a GitHub
1. En tu repositorio: **Add file > Upload files**.
2. Arrastra la carpeta **`data`** (con `sealed.json` dentro) junto al resto de archivos. Si no deja arrastrar la carpeta, usa **Add file > Create new file**, escribe `data/sealed.json` como nombre y pega el contenido.
3. **Commit changes**.

## Que se actualice solo cada día (opcional)
1. En el repositorio: **Add file > Create new file**.
2. En el nombre escribe exactamente `.github/workflows/update-sealed.yml` (al escribir las barras se crean las carpetas).
3. Pega el contenido del archivo `.github/workflows/update-sealed.yml` del zip y pulsa **Commit changes**.
4. Pestaña **Actions** del repositorio: si pide activarlas, acepta. Pulsa el flujo "Actualizar catalogo de sellados" y **Run workflow** para probarlo.
5. Tras unos minutos, `data/sealed.json` se actualizará solo cada día. Si falla, mira el aviso rojo en la pestaña Actions.

También puedes pedirme que lo regenere cuando quieras (yo lo hago aquí y te doy el archivo).


## Cómo se enteran de las novedades (resumen)
- **Cartas y colecciones de cartas:** salen solas. La app consulta TCGdex cada vez que buscas, así que cuando TCGdex añade una colección o una carta, aparece. La app además avisa al abrirla si hay colecciones nuevas desde la última vez.
  Ojo: TCGdex a veces tarda en añadir las cartas en español. Si una carta solo existe en inglés, la app la enseña al final de la lista marcada con **EN**.
- **Productos sellados:** salen del archivo `data/sealed.json`. Para que se actualice solo cada día hay que activar el flujo de GitHub de arriba (una sola vez). Sin eso, hay que regenerarlo a mano.
