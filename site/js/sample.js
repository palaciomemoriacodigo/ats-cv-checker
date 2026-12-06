// Oferta y CV inventados para el botón «Ver un ejemplo». Cualquier parecido con
// una empresa o una persona real es casualidad. Hay una versión en cada idioma de la página.

import { L } from './i18n.js';

const TITLE_ES = 'Responsable de marketing digital';

const OFFER_ES = `Responsable de marketing digital

Sobre nosotros
Brisa Hogar es una tienda online de muebles con sede en Valencia. Somos un equipo de 40 personas y crecemos un 30 % cada año.

Qué harás
- Planificar y gestionar las campañas de captación en Google Ads y Meta Ads.
- Mejorar el posicionamiento SEO de la tienda y coordinar el plan de contenidos.
- Analizar los resultados con Google Analytics y presentar informes mensuales a dirección.
- Gestionar el email marketing y las automatizaciones en HubSpot.

Requisitos
- Grado en Marketing, Publicidad o similar.
- Al menos 3 años de experiencia en marketing digital, preferiblemente en e-commerce.
- Experiencia demostrable con Google Ads y Meta Ads.
- Dominio de Google Analytics.
- Inglés nivel B2.

Se valorará
- Conocimientos de Shopify.
- Experiencia gestionando un presupuesto publicitario.

Qué ofrecemos
- Contrato indefinido, horario flexible y dos días de teletrabajo.`;

const CV_ES = `Ludwing Driz
Responsable de marketing digital
ludwing.driz@example.com | 600 123 456 | linkedin.com/in/ludwingdriz | Valencia

Perfil profesional
Especialista en marketing digital con 5 años de experiencia en tiendas online. Soy una persona proactiva y con ganas de aprender.

Experiencia profesional
Técnico de marketing digital, Muebles Lares 02/2022 – Actualidad
• Lancé 14 campañas en Google Ads con un presupuesto de 60.000 €.
• Encargado del SEO de la tienda y del email marketing.
• Responsable de coordinar la base de 8.000 clientes en HubSpot.
• Encargado de preparar los informes para dirección.

Ayudante de marketing, Decora Ya 09/2019 – 01/2022
• Redacción de contenidos para el blog y las redes sociales.
• Gestión de las fichas de producto de la tienda online.

Formación
Grado en Publicidad y Relaciones Públicas, Universitat de València 2015 – 2019

Habilidades
Google Ads, redes sociales, SEO, email marketing, HubSpot, Excel

Idiomas
Español: nativo
Inglés: B1`;


const TITLE_EN = 'Digital Marketing Manager';

const OFFER_EN = `Digital Marketing Manager

About us
Brisa Home is an online furniture store based in Manchester. We are a team of 40 people and we grow 30% every year.

What you will do
- Plan and manage acquisition campaigns on Google Ads and Meta Ads.
- Improve the store's SEO and coordinate the content plan.
- Analyse results with Google Analytics and present monthly reports to management.
- Manage email marketing and automations in HubSpot.

Requirements
- Degree in Marketing, Advertising or similar.
- At least 3 years of experience in digital marketing, preferably in e-commerce.
- Proven experience with Google Ads and Meta Ads.
- Strong command of Google Analytics.
- Spanish at B2 level.

Nice to have
- Knowledge of Shopify.
- Experience managing an advertising budget.

What we offer
- Permanent contract, flexible hours and two days of remote work.`;

const CV_EN = `Ludwing Driz
Digital Marketing Manager
ludwing.driz@example.com | 07700 900123 | linkedin.com/in/ludwingdriz | Manchester

Professional Summary
Digital marketing specialist with 5 years of experience in online stores. I am a proactive person who is eager to learn.

Work Experience
Digital Marketing Executive, Lares Furniture 02/2022 – Present
• Launched 14 campaigns on Google Ads with a budget of £60,000.
• Responsible for the store's SEO and email marketing.
• In charge of coordinating the database of 8,000 customers in HubSpot.
• Responsible for preparing the reports for management.

Marketing Assistant, Decora Now 09/2019 – 01/2022
• Helped with content for the blog and social media.
• Worked on the online store's product pages.

Education
Bachelor's degree in Advertising and Public Relations, University of Leeds 2015 – 2019

Skills
Google Ads, social media, SEO, email marketing, HubSpot, Excel

Languages
English: native
Spanish: B1`;

/** El ejemplo en el idioma de la página. */
export const sample = () => ({ title: L(TITLE_ES, TITLE_EN), offer: L(OFFER_ES, OFFER_EN), cv: L(CV_ES, CV_EN) });
