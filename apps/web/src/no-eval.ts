// First of all imports: Zod tries `new Function` when a schema is built, and core builds its own as
// it loads. The page's policy forbids it, and a browser reports each try (infra/template.yaml).
import * as z from 'zod';

z.config({ jitless: true });
