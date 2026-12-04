import { z } from "zod";

// Zod bouwt in Node en browsers een sneller parse-pad met `new Function`. Een strikte Content Security
// Policy (geen 'unsafe-eval', zoals de beheer-app die voert) blokkeert dat en meldt het als overtreding.
// In de browser gebruiken we daarom het eval-vrije pad. Dit moet draaien vóór het eerste schema wordt
// aangemaakt, vandaar dat index.ts dit bestand als allereerste importeert.
if (typeof window !== "undefined") z.config({ jitless: true });
