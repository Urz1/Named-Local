// Zod 4 compiles validators with `new Function`, which the admin CSP forbids (no 'unsafe-eval').
// Zod decides at schema-creation time, so this module must be the FIRST import of main.tsx.
import { z } from "zod";

z.config({ jitless: true });
