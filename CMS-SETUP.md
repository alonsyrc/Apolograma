# CMS de Apolograma (Sveltia) â€” guÃ­a de puesta en marcha

El sitio es 100% estÃ¡tico. Para poder agregar proyectos sin tocar HTML a mano
hay un panel visual (**Sveltia CMS**, en `/admin/`) que guarda cada proyecto
como un archivo JSON en `data/proyectos/<slug>.json` y sube las imÃ¡genes al
repo. Un GitHub Action corre `node build.mjs` en cada push y publica el
resultado en GitHub Pages.

## 1. Publica el repo

1. Crea un repositorio en GitHub (pÃºblico).
2. Sube **el contenido de esta carpeta** a la raÃ­z del repo, de modo que
   `index.html`, `admin/` y `.github/workflows/pages.yml` queden en la raÃ­z.
3. En **Settings â†’ Pages**: *Build and deployment â†’ Source: GitHub Actions*.

## 2. Conecta el CMS con tu repo

1. Abre `admin/config.yml` y reemplaza el valor de `backend.repo`:

   ```yaml
   backend:
     name: github
     repo: alonsyrc/Apolograma   # â† cÃ¡mbialo por el tuyo (owner/repo)
     branch: main
   ```

2. Haz commit de ese cambio (o edÃ­talo con cualquier editor).

## 3.Entra al panel (login con token)

GitHub Pages no puede hacer login OAuth por sÃ­ solo; el camino simple para
el dueÃ±o es entrar con un **Personal Access Token** de GitHub:

1. Abre `https://TU-DOMINIO/admin/` (o `http://127.0.0.1:4173/admin/` en local).
2. Elige **Sign In with Token** y sigue el enlace que ofrece para generar uno:
   - Fine-grained token, acceso **solo a este repositorio**.
   - Permiso **Contents: Read and write** (Metadata: Read se agrega solo).
3. PÃ©galo en el diÃ¡logo. El token vive solo en el almacenamiento local de tu
   navegador; quien no lo tenga no puede editar (la pÃ¡gina del panel es
   pÃºblica pero sin credenciales no sirve de nada).

> Opcional, para equipos con editores sin cuenta/tÃ©cnicos: montar el
> *Sveltia CMS Authenticator* (Cloudflare Worker + GitHub App) y poner su URL
> en `backend.base_url`. No es necesario para un solo administrador.

## 4. Agregar un proyecto desde el panel

1. En `/admin/` â†’ **Proyectos â†’ New project**.
2. Completa: TÃ­tulo (el slug/nombre de archivo se genera desde el tÃ­tulo),
   CategorÃ­a, Resumen, Imagen principal (hero), Texto introductorio y GalerÃ­a
   (sube las imÃ¡genes; quedan en `wp-content/uploads/cms/`).
3. Deja **â€œNo regenerarâ€ apagado** y guarda/publica.
4. El panel hace commit en el repo â†’ el Action corre `node build.mjs` â†’
   se genera `<slug>/index.html`, se agregan su slide en la home, su enlace
   en `/mapa/` y su entrada en `sitemap.xml` â†’ Pages lo publica.

## 5. A mano, si prefieres (sin panel)

1. Crea `data/proyectos/mi-proyecto.json` copiando la estructura de otro
   (campos: `title`, `order`, `year`, `category`, `summary`, `hero`,
   `ogImage`, `body`, `gallery: [{src, alt, caption}]`, `behance`, `custom`).
   Coloca las imÃ¡genes en `wp-content/uploads/cms/` (o en la ruta que uses).
2. Corre `node build.mjs` y commitea todo junto.

## Notas

- **Everest y Corral** tienen `"custom": true`: son pÃ¡ginas hechas a mano y
  el generador **no las toca** (solo aparecen en home/mapa/sitemap desde sus
  datos). El resto de proyectos (incluidos los importados de Behance) se
  regeneran desde su JSON.
- Los proyectos **duplicados con Behance** (Aurora Power, Snapping, Flynt,
  Apolograma) se regeneran con el contenido de Behance, conservando su URL.
- â€œBrew Brothersâ€ (en inglÃ©s) quedÃ³ excluido a propÃ³sito; â€œBrew Brothers
  (EspaÃ±ol)â€ sÃ­ estÃ¡ publicado.
- Local: `node build.mjs` para regenerar y `node serve.mjs` para verlo.
