import { z } from 'zod';

export const mapUploadSchema = z.object({
  name: z.string().trim().min(1).max(40),
  width: z.number().int().min(5).max(50),
  height: z.number().int().min(5).max(50),
  tilesB64: z.string().min(1),
  units: z.array(
    z.object({
      type: z.number().int().min(0).max(11),
      faction: z.number().int().min(1).max(6),
      x: z.number().int().min(0).max(50),
      y: z.number().int().min(0).max(50),
    }),
  ).max(200),
});
