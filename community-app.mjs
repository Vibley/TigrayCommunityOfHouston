import { listing, postDetail } from './posts.mjs';
import {registerSearchRoutes, withMetadata} from './seo.mjs';
import {sitePage} from './pages.mjs';
import { registerAdmin } from './admin.mjs';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { registerMembershipRoute } from './membership.mjs';

const thankYouTemplate = await readFile(new URL('./views/thank-you.html', import.meta.url), 'utf8');
const campaign = 'https://www.zeffy.com/en-US/donation-form/make-a-difference-for-houston-tigray-community';
const invitation = 'Join me in supporting the Tigray Community of Houston! Every gift helps bring families together and keep Tigrayan traditions alive.';
const shareText = encodeURIComponent(invitation + '\n\n' + campaign);
const sharing = (await readFile(new URL('./views/campaign-share.html', import.meta.url), 'utf8'))
  .replace('{{invitation}}', invitation).replaceAll('{{shareText}}', shareText)
  .replace('{{campaignUrl}}', encodeURIComponent(campaign))
  .replace('{{quote}}', encodeURIComponent(invitation)).replace('{{campaign}}', campaign);

const appreciation = {
  membership: {
    heading: 'Thank you for being a member',
    message: 'Your membership brings Tigrayan families together in Houston. From our community picnic to Ashenda, you help create places where younger generations can learn our traditions and make them their own.'
  },
  donation: {
    heading: 'Thank you for your generosity',
    message: 'Your gift helps the Tigray Community of Houston welcome new families, bring neighbors together, and share our culture with the next generation. We’re grateful for your support.'
  }
};

export function createApp(pool, hosted=null) {
  const app = express();
  app.disable('x-powered-by');
  if (hosted) app.use(hosted.guard);
  registerSearchRoutes(app,pool);
  app.get(['/become-a-member','/become-a-member/index.html'],async (_req,res)=>{
    const html=await readFile(new URL('./public/become-a-member/index.html',import.meta.url),'utf8');
    res.type('html').send(withMetadata(html,'/become-a-member/'));
  });

  // Public redirect destinations only. Never use a visit as evidence of payment.
  for (const [kind, copy] of Object.entries(appreciation)) {
    const path = '/thank-you/' + kind;
    const html = thankYouTemplate.replaceAll('{{kind}}', kind)
      .replaceAll('{{heading}}', copy.heading).replace('{{message}}', copy.message)
      .replace('{{sharing}}', kind === 'donation' ? sharing : '');
    app.get(path, (req, res) => {
      res.set({
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer'
      });
      if (req.originalUrl.includes('?')) return res.redirect(303, path);
      res.type('html').send(html);
    });
  }

  for (const [path, page] of Object.entries({'/':'home','/index.html':'home','/about':'about','/resources':'resources','/resources/index.html':'resources','/events':'celebrations'})) {
    const canonical=page==='resources'?'/resources/':page==='home'?'/':path;
    app.get(path, async (_req,res)=>res.type('html').send(withMetadata(await sitePage(pool,page),canonical)));
  }

  if (!hosted) app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
  app.get('/programs', (_req, res) => res.redirect(301, '/'));

  const sectionPages = {
    '/news': './views/news.html',
    '/events': './views/events.html',
    '/contact': './views/contact.html'
  };

  for (const [path, view] of Object.entries(sectionPages)) {
    const directory = path === '/events' || path === '/news';
    const routes = path==='/events' ? '/events/:slug' : directory ? [path, path + '/:slug'] : path;
    app.get(routes, async (req, res) => {
      const homepage = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');
      let content = await readFile(new URL(view, import.meta.url), 'utf8');
      let post;
      if (directory) {
        const kind = path.slice(1);
        if (req.params.slug) {
          if (!pool) return res.sendStatus(503);
          const detail=await postDetail(pool,kind,req.params.slug);
          if (!detail) return res.sendStatus(404);
          if (detail.redirect) return res.redirect(301,detail.redirect);
          post=detail.post;
          content=`<section class="wrap ${kind==='news'?'newsroom':'events-directory'}">${detail.html}<a class="text-link preview-link" href="${path}">View all ${kind} →</a></section>`;
        } else {
          const posts=await listing(pool,kind,true);
          content=content.replace('<!-- ' + kind + ' -->', () => posts);
        }
      }
      const page = homepage
        .replace('<script src="/slideshow.js" defer></script>', path === '/contact' ? '<script src="/form.js" defer></script>' : '')
        .replace(`href="${path}"`, `href="${path}" aria-current="page"`)
        .replace(/(<main\b[^>]*>)[\s\S]*?(<\/main>)/, (_match, start, end) =>
          `${start.replace('<main ', '<main class="section-page" ')}\n    ${content}\n  ${end}`
        );
      res.type('html').send(withMetadata(page,path,post));
    });
  }
  app.post('/contact', express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 8 }), async (req, res) => {
    const fields = ['name', 'email', 'topic', 'message'].map(key =>
      typeof req.body?.[key] === 'string' ? req.body[key].trim() : ''
    );
    const [name, email, topic, message] = fields;
    const topics = ['General question', 'Volunteering', 'Community programs'];
    if (!name || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        || !topics.includes(topic) || !message || message.length > 2000) {
      return res.status(400).json({ message: 'Check the form fields and try again.' });
    }
    if (!pool) {
      return res.status(503).json({ message: 'Messaging is unavailable until the local database is configured.' });
    }
    try {
      await pool.query(
        'INSERT INTO contact_messages (name, email, topic, message) VALUES ($1, $2, $3, $4)',
        fields
      );
      return res.status(201).json({ message: 'Your message was received. Thank you for reaching out!' });
    } catch (error) {
      console.error('Could not save contact message', error.code);
      return res.status(503).json({ message: 'Your message could not be saved. Please try again later.' });
    }
  });
  registerMembershipRoute(app, pool);
  registerAdmin(app, pool, hosted);

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status === 413 ? 413 : 500).json({
      message: error.status === 413 ? 'Your message is too large.' : 'Something went wrong. Please try again.'
    });
  });
  return app;
}
