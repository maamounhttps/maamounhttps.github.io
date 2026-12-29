import { createHash } from 'node:crypto'
import { createReadStream, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { APP_NAME } from './src/config.ts'
import { checkEnv } from './src/env.ts'

/**
 * The list of things the browser is allowed to do on our site.
 * Even if someone manages to inject a script, the browser refuses to run it.
 */
function contentSecurityPolicy(supabaseUrl: string): string {
  return [
    "default-src 'self'",
    `connect-src 'self' ${supabaseUrl}`,
    // "blob:" is for the photos that the student is preparing.
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')
}

/** Writes the site name and, in the production build only, the security policy into index.html. */
function htmlPlugin(supabaseUrl: string, isBuild: boolean): Plugin {
  return {
    name: 'daftari-html',
    transformIndexHtml(html) {
      return {
        html: html.replaceAll('__APP_NAME__', APP_NAME),
        tags: isBuild
          ? [
              {
                tag: 'meta',
                attrs: {
                  'http-equiv': 'Content-Security-Policy',
                  content: contentSecurityPolicy(supabaseUrl),
                },
                injectTo: 'head-prepend',
              },
              { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' } },
              // Starts the connection to Supabase while the site is still loading.
              { tag: 'link', attrs: { rel: 'preconnect', href: supabaseUrl, crossorigin: '' } },
            ]
          : [],
      }
    },
  }
}

/**
 * The PDF viewer needs extra files for some scanned images and fonts.
 * Copies them to /pdfjs/ in the build, and serves them during development.
 */
function pdfAssetsPlugin(): Plugin {
  const source = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  const files = ['wasm', 'standard_fonts'].flatMap((folder) =>
    readdirSync(path.join(source, folder))
      .filter((name) => !name.startsWith('quickjs')) // only for scripts inside PDFs
      .map((name) => `${folder}/${name}`),
  )
  return {
    name: 'daftari-pdf-assets',
    generateBundle() {
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: `pdfjs/${file}`,
          source: readFileSync(path.join(source, file)),
        })
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (request, response, next) => {
        const file = files.find((name) => `/${name}` === request.url)
        if (!file) return next()
        if (file.endsWith('.js')) response.setHeader('Content-Type', 'text/javascript')
        if (file.endsWith('.wasm')) response.setHeader('Content-Type', 'application/wasm')
        createReadStream(path.join(source, file)).pipe(response)
      })
    },
  }
}

/** What a phone needs to install the site: its name, its icons, and the service worker. */
function installPlugin(): Plugin {
  return {
    name: 'daftari-install',
    apply: 'build',
    generateBundle(_options, bundle) {
      const icon = (name: string, size: number, purpose: string) => ({
        src: `/icons/${name}.png`,
        sizes: `${size}x${size}`,
        type: 'image/png',
        purpose,
      })
      const manifest = {
        id: '/',
        name: APP_NAME,
        short_name: APP_NAME,
        description: 'Documents de cours vérifiés. Projet étudiant indépendant.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f4f5f7',
        theme_color: '#24469c',
        icons: [
          icon('icon-192', 192, 'any'),
          icon('icon-512', 512, 'any'),
          icon('maskable-512', 512, 'maskable'),
        ],
      }
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify(manifest, null, 2),
      })

      // Only what the first page needs. The rest is kept when somebody uses it.
      const files = Object.values(bundle)
        .filter((file) => (file.type === 'chunk' ? file.isEntry : file.fileName.endsWith('.css')))
        .flatMap((file) => [file.fileName, ...(file.type === 'chunk' ? file.imports : [])])
        .map((name) => `/${name}`)
      const first = [...new Set(files)].sort()
      // What the offline packs need: their page, the PDF viewer, and everything these two import.
      const needed = new Set<string>()
      const add = (name: string) => {
        const file = bundle[name]
        if (file?.type !== 'chunk' || needed.has(`/${name}`)) return
        needed.add(`/${name}`)
        file.imports.forEach(add)
      }
      for (const file of Object.values(bundle)) {
        const name = file.fileName
        if (file.type === 'chunk') {
          if (/\/(pages\/Packs|components\/PdfPreview)\.tsx$/.test(file.facadeModuleId ?? ''))
            add(name)
        } else if (
          name.includes('pdf.worker') ||
          // The "nowasm" files are for browsers that are too old for this site.
          (name.startsWith('pdfjs/') && !/LICENSE|nowasm/.test(name))
        ) {
          needed.add(`/${name}`)
        }
      }
      const viewer = [...needed].filter((name) => !first.includes(name)).sort()
      if (viewer.length < 5) this.error('The files of the offline packs were not found.')

      const read = (name: string) => readFileSync(path.resolve(import.meta.dirname, name), 'utf8')
      const list = JSON.stringify(first)
      const viewerList = JSON.stringify(viewer)
      // The names in /assets/ change with their content. The page and pdfjs must be added.
      const { version: pdfjs } = JSON.parse(read('node_modules/pdfjs-dist/package.json')) as {
        version: string
      }
      const template = read('src/sw.js')
      const version = createHash('sha256')
        .update([list, viewerList, read('index.html'), pdfjs, template].join())
        .digest('hex')
        .slice(0, 12)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', version)
          .replace('__FILES__', list)
          .replace('__VIEWER__', viewerList),
      })
    },
  }
}

export default defineConfig(({ command, mode }) => {
  // Stops here, with a clear message, if a value is missing or if a secret key was pasted.
  const env = checkEnv(loadEnv(mode, process.cwd(), 'VITE_'))

  return {
    // The site is at the root of https://<org>.github.io/
    base: '/',
    plugins: [
      react(),
      htmlPlugin(env.supabaseUrl, command === 'build'),
      pdfAssetsPlugin(),
      installPlugin(),
    ],
    // Google sends the user back to this exact address, so never switch port silently.
    server: { port: 5173, strictPort: true },
  }
})
