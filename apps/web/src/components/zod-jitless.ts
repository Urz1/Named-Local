// Must be the FIRST import of any island that builds Zod schemas. Zod decides at schema-creation
// time whether to compile validators with `new Function`; our Content-Security-Policy forbids
// eval, so we switch the JIT off before packages/core creates its schemas.
import { z } from "zod";

z.config({ jitless: true });
