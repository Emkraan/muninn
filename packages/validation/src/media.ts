import z from "zod";
import { zfd } from "zod-form-data";

import { createCustomErrorParams } from "./form/i18n";

export const supportedMediaUploadFormats = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

const maxMediaSizeInBytes = 1024 * 1024 * 32;

/** The same upload as {@link mediaUploadSchema} for callers that send JSON instead of a form. */
export const mediaCreateSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  contentType: z.enum(supportedMediaUploadFormats),
  contentBase64: z
    .base64()
    .min(1)
    // Four base64 characters carry three bytes.
    .refine((value) => (value.length * 3) / 4 <= maxMediaSizeInBytes + 2, "The picture is larger than 32 MB")
    .describe("The picture itself, base64 encoded, at most 32 MB."),
});

export const mediaUploadSchema = zfd.formData({
  files: zfd.repeatable(
    z.array(
      zfd.file().check((context) => {
        if (!supportedMediaUploadFormats.includes(context.value.type)) {
          context.issues.push({
            code: "custom",
            params: createCustomErrorParams({
              key: "invalidFileType",
              params: { expected: `one of ${supportedMediaUploadFormats.join(", ")}` },
            }),
            input: context.value.type,
          });
          return;
        }

        if (context.value.size > maxMediaSizeInBytes) {
          // Don't forget to update the limit in nginx.conf (client_max_body_size)
          context.issues.push({
            code: "custom",
            params: createCustomErrorParams({
              key: "fileTooLarge",
              params: { maxSize: "32 MB" },
            }),
            input: context.value.size,
          });
          return;
        }
      }),
    ),
  ),
});
