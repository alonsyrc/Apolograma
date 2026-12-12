# CMS de Apolograma (Sveltia) — guía de puesta en marcha

El sitio es 100% estático. Para poder agregar proyectos sin tocar HTML a mano
hay un panel visual (**Sveltia CMS**, en `/admin/`) que guarda cada proyecto
como un archivo JSON en `data/proyectos/<slug>.json` y sube las imágenes al
repo. Un GitHub Action corre `node build.mjs` en cada push y publica el
resultado en GitHub Pages.

## 1. Publica el repo

1. Crea un repositorio en GitHub (público).
2. Sube **el contenido de esta carpeta** a la raíz del repo, de modo que
   `index.html`, `admin/` y `.github/workflows/pages.yml` queden en la raíz.
3. En **Settings → Pages**: *Build and deployment → Source: GitHub Actions*.

## 2. Conecta el CMS con tu repo

1. Abre `admin/config.yml` y reemplaza el valor de `backend.repo`:

   ```yaml
   backend:
     name: github
     repo: TU-USUARIO/TU-REPO   # ← cámbialo por el tuyo (owner/repo)
     branch: main
   ```

2. Haz commit de ese cambio (o edítalo con cualquier editor).

## 3.Entra al panel (login con token)

GitHub Pages no puede hacer login OAuth por sí solo; el camino simple para
el dueño es entrar con un **Personal Access Token** de GitHub:

1. Abre `https://TU-DOMINIO/admin/` (o `http://127.0.0.1:4173/admin/` en local).
2. Elige **Sign In with Token** y sigue el enlace que ofrece para generar uno:
   - Fine-grained token, acceso **solo a este repositorio**.
   - Permiso **Contents: Read and write** (Metadata: Read se agrega solo).
3. Pégalo en el diálogo. El token vive solo en el almacenamiento local de tu
   navegador; quien no lo tenga no puede editar (la página del panel es
   pública pero sin credenciales no sirve de nada).

> Opcional, para equipos con editores sin cuenta/técnicos: montar el
> *Sveltia CMS Authenticator* (Cloudflare Worker + GitHub App) y poner su URL
> en `backend.base_url`. No es necesario para un solo administrador.

## 4. Agregar un proyecto desde el panel

1. En `/admin/` → **Proyectos → New project**.
2. Completa: Título (el slug/nombre de archivo se genera desde el título),
   Categoría, Resumen, Imagen principal (hero), Texto introductorio y Galería
   (sube las imágenes; quedan en `wp-content/uploads/cms/`).
3. Deja **“No regenerar” apagado** y guarda/publica.
4. El panel hace commit en el repo → el Action corre `node build.mjs` →
   se genera `<slug>/index.html`, se agregan su slide en la home, su enlace
   en `/mapa/` y su entrada en `sitemap.xml` → Pages lo publica.

## 5. A mano, si prefieres (sin panel)

1. Crea `data/proyectos/mi-proyecto.json` copiando la estructura de otro
   (campos: `title`, `order`, `year`, `category`, `summary`, `hero`,
   `ogImage`, `body`, `gallery: [{src, alt, caption}]`, `behance`, `custom`).
   Coloca las imágenes en `wp-content/uploads/cms/` (o en la ruta que uses).
2. Corre `node build.mjs` y commitea todo junto.

## Notas

- **Everest y Corral** tienen `"custom": true`: son páginas hechas a mano y
  el generador **no las toca** (solo aparecen en home/mapa/sitemap desde sus
  datos). El resto de proyectos (incluidos los importados de Behance) se
  regeneran desde su JSON.
- Los proyectos **duplicados con Behance** (Aurora Power, Snapping, Flynt,
  Apolograma) se regeneran con el contenido de Behance, conservando su URL.
- “Brew Brothers” (en inglés) quedó excluido a propósito; “Brew Brothers
  (Español)” sí está publicado.
- Local: `node build.mjs` para regenerar y `node serve.mjs` para verlo.
