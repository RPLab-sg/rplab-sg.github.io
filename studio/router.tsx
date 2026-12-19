import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Outlet, ScrollRestoration } from 'react-router';
import { PageLayout } from '@/components/layout/PageLayout';
import { useLocale } from '@/i18n/useLocale';
import * as home from '@/routes/home';
import * as people from '@/routes/people';
import * as detail from '@/routes/people-detail';
import * as news from '@/routes/news';
import * as outputs from '@/routes/outputs';
import * as research from '@/routes/research';
import * as contact from '@/routes/contact';
import { Studio } from './controls';
import '@/styles/global.css';
import './studio.css';
function Shell() {
  const locale = useLocale();
  return (
    <Studio>
      <PageLayout locale={locale}>
        <Outlet />
      </PageLayout>
      <ScrollRestoration />
    </Studio>
  );
}
const pages = { '': home, news, outputs, contact, people, 'people/:slug': detail, research };
const router = createBrowserRouter([
  {
    Component: Shell,
    children: ['', 'en/'].flatMap((prefix) =>
      Object.entries(pages).map(([path, m]) => ({
        path: prefix + path,
        Component: m.default,
        loader: ({
          request,
          params,
        }: {
          request: Request;
          params: Record<string, string | undefined>;
        }) => m.loader({ request, params: { slug: params.slug ?? '' } }),
      })),
    ),
  },
]);
createRoot(document.getElementById('studio')!).render(<RouterProvider router={router} />);
