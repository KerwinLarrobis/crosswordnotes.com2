import { defineConfig } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
import { links, metadata, origin } from './src/routes.ts'

// Produce crawler-readable metadata without a runtime server or any puzzle state.
function head(route: string) {
  const { title, description, url } = metadata(route)
  return `<title>${title}</title>
 <link rel="canonical" href="${url}">
 <meta name="description" content="${description}">
 <meta property="og:title" content="${title}">
 <meta property="og:description" content="${description}">
 <meta property="og:url" content="${url}">
 <meta property="og:type" content="website">
 <meta property="og:image" content="${origin}/studio.png">
 <meta name="twitter:card" content="summary_large_image">
 ${route === '/404' ? '<meta name="robots" content="noindex">' : ''}`
}
export default defineConfig({
  build: { license: { fileName: 'third-party-licenses.md' } },
  worker: { format: 'es' },
  define: { __WORDNET_NOTICE__: JSON.stringify(readFileSync('public/lex/LICENSE.txt', 'utf8')) },
  plugins: [
    {
      name: 'public-pages',
      apply: 'build',
      closeBundle() {
        const html = readFileSync('dist/index.html', 'utf8')
        const routes = ['/', ...Object.keys(links)]
        for (const route of [...routes, '/404']) {
          const file = route === '/' ? '/index' : route
          writeFileSync('dist' + file + '.html', html.replace(/<title>[^]*?<\/title>/, head(route)))
        }
        writeFileSync(
          'dist/sitemap.xml',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            routes.map((route) => '<url><loc>' + origin + route + '</loc></url>').join('') +
            '</urlset>',
        )
        writeFileSync(
          'dist/robots.txt',
          'User-agent: *\nAllow: /\nSitemap: ' + origin + '/sitemap.xml\n',
        )
      },
    },
  ],
})
