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
    "img-src 'self' data:",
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
            ]
          : [],
      }
    },
  }
}

export default defineConfig(({ command, mode }) => {
  // Stops here, with a clear message, if a value is missing or if a secret key was pasted.
  const env = checkEnv(loadEnv(mode, process.cwd(), 'VITE_'))

  return {
    // The site is at the root of https://<org>.github.io/
    base: '/',
    plugins: [react(), htmlPlugin(env.supabaseUrl, command === 'build')],
    // Google sends the user back to this exact address, so never switch port silently.
    server: { port: 5173, strictPort: true },
  }
})
