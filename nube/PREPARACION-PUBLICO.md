# Preparar la app para abrirla al público (fuera de Amazon)

Esto es una lista de trabajo, no asesoramiento legal. Lo marcado con ⚖️ conviene que lo revise un abogado o gestor.
Estado: ✅ hecho en el código · 🟡 borrador/parcial · ⬜ pendiente · 👤 decisión tuya.

## 0. Antes de nada (bloqueante)
- ⬜👤 **Aclarar con tu manager / equipo legal de Amazon** si puedes llevarte este código y desarrollar el proyecto fuera, y si hay que declararlo en la herramienta de conflicto de intereses.
  La política que encontré dice que las actividades externas no deben hacerse con equipo de Amazon. El código se ha escrito en un entorno de Amazon.
  Mientras no esté aclarado, no lo publiques como producto abierto.

## 1. Quién lo ofrece (responsable)
- ⬜👤 Decidir si lo ofreces como persona física (autónomo) o como sociedad. ⚖️
- ⬜ Si cobras o hay actividad económica, alta de actividad y obligaciones fiscales (hablar con un gestor). ⚖️
- ⬜ Datos de contacto reales (nombre/razón social, NIF, domicilio, email) para la política de privacidad y los términos.

## 2. Protección de datos (RGPD / LOPDGDD)
Datos que trata la app hoy: email, contraseña (cifrada por Supabase), colección, precios pagados, fechas, notas y fotos que sube el usuario, IP en logs de proveedores.
- 🟡 Política de privacidad: `privacidad.html` (borrador con campos `[COMPLETAR]`). ⚖️
- 🟡 Términos de uso: `terminos.html` (borrador). ⚖️
- ✅ Casilla obligatoria de aceptación al crear cuenta, con enlaces a ambos textos.
- ✅ **Exportar** mis datos (Colección > Copia de seguridad > Exportar).
- ✅ **Eliminar mi cuenta y mis datos** (☁ Cuenta). Requiere ejecutar `nube/supabase-borrar-cuenta.sql` en Supabase una vez.
- ⬜ Confirmar que el proyecto de Supabase está en una **región de la UE** (en un proyecto ya creado no se puede cambiar: habría que crear otro y migrar).
- ⬜ Revisar y aceptar el **acuerdo de encargado de tratamiento (DPA)** de Supabase y sus garantías para transferencias fuera de la UE. ⚖️
- ⬜ Anotar el **registro de actividades de tratamiento** (qué datos, para qué, con quién, cuánto tiempo). Con la lista de arriba ya tienes la base. ⚖️
- ⬜ Definir el plazo de copias de seguridad y cuánto tardas en atender un derecho (acceso, supresión…): normalmente 1 mes.
- ⬜ Edad mínima (en España el consentimiento propio es a partir de 14 años). Decidir si preguntas la edad. ⚖️
- ⬜ Procedimiento si hay una brecha de seguridad (avisar a la AEPD en 72 h si procede). ⚖️
- Almacenamiento local (sesión y copia de la colección): es imprescindible para funcionar, no hay cookies de seguimiento ni analítica. Si añades analítica o publicidad, hará falta aviso de cookies/consentimiento.
- Terceros que ven la IP del usuario: GitHub Pages, TCGdex (datos), jsDelivr (solo al escanear) y TCGplayer (algunas imágenes). Ya constan en la política.

## 3. Datos y marcas de terceros (el mayor riesgo para abrirlo al público)
- ⬜ **Pokémon**: nombre, cartas e imágenes son de The Pokémon Company / Nintendo / Creatures / Game Freak. Revisar su política de contenido de fans y si permiten mostrar imágenes de cartas en una app. ⚖️
- ⬜ **TCGdex**: los términos de su web dicen que el contenido va con licencia CC BY-SA 4.0 y la base de datos con MIT; además indican que las imágenes y la información de cartas están licenciadas por The Pokémon Company. Escribir a terms@tcgdex.net para preguntar por uso comercial/abierto y límites de peticiones.
- 🟡 **Cardmarket, precio por idioma**: hoy la app abre Cardmarket ya filtrado por idioma y estado, y el usuario escribe el precio en la tabla de porcentajes. La vía automática es su API (filtro por idioma y estado), restringida a vendedores profesionales con aprobación manual; requeriría un servidor propio.
- ⬜ **Cardmarket**: no pude leer sus términos. Antes de enseñar sus precios en una app pública, revisar cómo permiten reutilizar sus datos (su API oficial tiene condiciones propias). ⚖️
- ⬜ **TCGplayer / tcgcsv.com**: la app usa imágenes de TCGplayer cuando TCGdex no tiene la foto, y el catálogo de productos sellados sale de datos de TCGplayer copiados en tcgcsv.com (USD). Revisar las condiciones de uso de ambos para una app pública, o quitar ese respaldo y el catálogo. ⚖️
- ⬜ **Valores graduados (PSA)**: no hay fuente gratuita automática; hoy los escribe el usuario. Si algún día se quiere automático, hará falta una API de pago (PriceCharting u otra) usada desde un servidor, nunca con la clave dentro de la app.
- ✅ Aviso de que no hay afiliación con Pokémon, Cardmarket ni TCGplayer (en la política y los términos).
- 👤 Considera que, si no consigues permiso para los precios o las imágenes, la app pública tendría que funcionar sin ellos (por ejemplo, colección manual con fotos del propio usuario).

## 4. Seguridad y cuentas
- ⬜ **Registro abierto**: hoy cualquiera puede crear cuentas con un email falso. Para el público: activar confirmación de email y poner un servicio de correo propio (SMTP), porque el de prueba de Supabase tiene límites muy bajos.
- ⬜ **"Olvidé mi contraseña"**: no existe. Es imprescindible en una app pública.
- ⬜ Protección contra abuso: CAPTCHA o límites de registro (Supabase los ofrece; revisar su panel).
- ⬜ Revisar que las reglas de acceso (RLS) están activas: crear dos cuentas de prueba y comprobar que una no ve los datos de la otra.
- ⬜ Contraseñas: pedir una longitud mínima mayor y/o ofrecer entrar con Google/Apple.
- ⬜ Copias de seguridad de la base de datos y plan si Supabase falla o cambia sus condiciones.
- ⬜ Un "vigilante": alertas si te acercas a los límites del plan gratuito (almacenamiento, usuarios, tráfico). No he comprobado esos límites.

## 5. Producto y técnica
- ⬜ Dominio propio y nombre definitivo (comprobar que no choca con marcas). ⚖️
- ⬜ Fotos: hoy van dentro de los datos en base64; con mucho uso conviene moverlas a almacenamiento de archivos.
- ⬜ Mejorar el escáner con fotos reales de móviles (hoy solo probado con imágenes limpias).
- ⬜ Idiomas: la interfaz está solo en español.
- ⬜ Accesibilidad básica y prueba en varios móviles y navegadores.
- ⬜ Pruebas automáticas y un entorno de pruebas separado del de producción.
- ⬜ Un canal de soporte (email) y un registro de incidencias.

## 6. Si algún día va a las tiendas de apps
- ⬜ Empaquetar la web como app (Capacitor u otra). Cuentas de desarrollador: Apple y Google (de pago).
- ⬜ Apple exige poder **eliminar la cuenta dentro de la app** (✅ ya está) y declarar los datos que recoges (etiqueta de privacidad); Google pide su formulario de "seguridad de los datos".
- ⬜ Las tiendas cobran comisión si vendes dentro de la app.
- ⬜ Pasos de revisión: pueden rechazar apps que usan contenido con marca sin permiso.

## 7. Monetización (si algún día)
- ⬜👤 Solo después de resolver 0, 1 y 3. Opciones: gratis, suscripción por sincronización/funciones extra, afiliación (si las tiendas la ofrecen).
- ⬜ Cambiaría la política de privacidad, los términos y la parte fiscal. ⚖️

## Orden recomendado
1. Aclarar el punto 0. 2. Resolver los permisos de datos e imágenes (punto 3). 3. Rellenar los textos legales y revisarlos. 4. Reforzar cuentas (punto 4). 5. Abrir a un grupo pequeño (beta) y, después, al público.
