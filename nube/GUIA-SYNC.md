# Sincronizar tu colección entre dispositivos (paso a paso)

Con esto, abres la app en cualquier móvil u ordenador, entras con tu email y ves la misma colección.
Tardas unos 15 minutos. Se hace una sola vez.

> Usa una cuenta **personal** (tu email personal), no una de la empresa.
> Supabase puede cambiar los nombres de los menús; si algo no coincide, busca algo parecido.

## Parte 1. Crear tu base de datos (Supabase)

1. Entra en https://supabase.com y pulsa **Start your project**. Regístrate con tu email personal o con GitHub.
2. Pulsa **New project**.
   - **Name:** `tcg-precios`
   - **Database password:** pon una contraseña y **guárdala** (no la vas a usar en la app).
   - **Region:** una de Europa (por ejemplo Frankfurt o Irlanda).
   - **Plan:** Free (gratis). Mira antes qué límites tiene el plan gratuito.
3. Espera 1 o 2 minutos a que se cree el proyecto.

## Parte 2. Crear la tabla donde se guarda todo

1. En el menú de la izquierda pulsa **SQL Editor**, luego **New query**.
2. Abre el archivo `nube/supabase.sql` de esta carpeta, copia **todo** su contenido y pégalo.
3. Pulsa **Run**. Debe decir "Success".

## Parte 3. Evitar el correo de confirmación (más fácil)

1. Menú izquierdo: **Authentication**, luego **Sign In / Providers** (o **Providers**), luego **Email**.
2. Desactiva **Confirm email**. Guarda.

   (Si lo dejas activado, al crear la cuenta te llegará un correo que debes confirmar antes de entrar. Funciona igual, pero con un paso más.)

## Parte 4. Copiar las dos claves

1. Menú izquierdo: **Project Settings** (la rueda), luego **API** (o **Data API / API Keys**).
2. Copia estos dos datos:
   - **Project URL**: algo como `https://abcdefgh.supabase.co`
   - La clave llamada **anon public** (o **publishable**).
3. **No copies** la que se llama **service_role** o **secret**. Esa nunca va en la app.

## Parte 5. Ponerlas en la app

1. Abre el archivo `config.js` con el Bloc de notas.
2. Pega tus dos datos entre las comillas:

   ```js
   window.TCG_CONFIG = {
     SUPABASE_URL: 'https://abcdefgh.supabase.co',
     SUPABASE_ANON_KEY: 'tu-clave-anon-aqui'
   };
   ```
3. Guarda el archivo.
4. Sube a GitHub **los archivos de la app** (incluido `config.js`), reemplazando los anteriores.
   No hace falta subir la carpeta `nube`.
5. Espera unos 10 minutos y abre la app. Abajo debe poner **Versión v15**.

## Parte 6. Usarlo

**En el primer dispositivo (el que ya tiene tu colección):**
1. Pestaña **Colección**, botón **☁ Cuenta**.
2. Escribe tu email y una contraseña (mínimo 6 caracteres) y pulsa **Crear cuenta**.
3. Verás "☁ Sincronizado" con la hora.

**En cada dispositivo nuevo:**
1. Abre la app, **Colección**, **☁ Cuenta**.
2. Mismo email y contraseña, pulsa **Entrar**.
3. Aparece tu colección.

## Cómo funciona
- Se sincroniza al abrir la app, al volver a ella y unos segundos después de cada cambio.
- Si cambias cosas en dos dispositivos, se juntan los cambios. Para una misma carta, gana el cambio más reciente en lo que editas tú (cantidad, precio pagado). Los precios de mercado se quedan con el dato más nuevo.
- Sin internet, la app funciona igual con lo guardado en el móvil y sincroniza cuando vuelvas a tener conexión.
- **Cerrar sesión** no borra nada del móvil.

## Si algo falla
- **"La nube aún no está configurada":** `config.js` está vacío o no se ha subido. Revisa la Parte 5.
- **"Email o contraseña incorrectos":** revisa los datos. Si olvidaste la contraseña, en Supabase ve a Authentication, Users, y restablécela desde ahí (la app no tiene "olvidé mi contraseña").
- **Error al crear cuenta:** mira si la Parte 3 está hecha y si la URL y la clave están bien copiadas, sin espacios.
- **No se ve lo de otro dispositivo:** pulsa **☁ Cuenta**, luego **Sincronizar ahora**, en los dos dispositivos.

## Lo que debes saber
- Tu colección (qué tienes, lo que pagaste, los productos y sus fotos) se guarda en tu proyecto de Supabase. Solo tu cuenta puede leerla.
- La clave `anon` es pública por diseño. Lo que protege tus datos es la tabla con las reglas del archivo `supabase.sql`. No te saltes la Parte 2.
- Pulsa **Exportar** de vez en cuando como copia extra.
