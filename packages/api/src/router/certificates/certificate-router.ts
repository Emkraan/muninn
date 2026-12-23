import { X509Certificate } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { zfd } from "zod-form-data";
import { z } from "zod/v4";

import {
  addCustomRootCertificateAsync,
  loadCustomRootCertificatesAsync,
  removeCustomRootCertificateAsync,
} from "@homarr/core/infrastructure/certificates";
import { createLogger } from "@homarr/core/infrastructure/logs";
import { and, eq } from "@homarr/db";
import { trustedCertificateHostnames } from "@homarr/db/schema";
import {
  certificateCreateSchema,
  certificateValidFileNameSchema,
  checkCertificateFile,
} from "@homarr/validation/certificates";

import { createTRPCRouter, permissionRequiredProcedure } from "../../trpc";
import { documentedOutput } from "../../documented-output";

const logger = createLogger({ module: "certificateRouter" });

const parseCertificate = (content: string) => {
  try {
    return new X509Certificate(content);
  } catch {
    return null;
  }
};

const addTrustedCertificateAsync = async (fileName: string, content: string) => {
  const certificate = parseCertificate(content);
  if (!certificate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid certificate",
    });
  }

  await addCustomRootCertificateAsync(fileName, content);

  logger.info("Added trusted certificate", {
    subject: certificate.subject,
    issuer: certificate.issuer,
  });
};

export const certificateRouter = createTRPCRouter({
  addCertificate: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .input(
      zfd.formData({
        file: zfd.file().check(checkCertificateFile),
      }),
    )
    .mutation(async ({ input }) => {
      await addTrustedCertificateAsync(input.file.name, await input.file.text());
    }),
  createCertificate: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/certificates",
        operationId: "create_certificate",
        summary: "Trust a certificate, given as PEM text.",
        tags: ["certificates"],
        protect: true,
      },
    })
    .input(certificateCreateSchema)
    .output(z.void())
    .mutation(async ({ input }) => {
      await addTrustedCertificateAsync(input.fileName, input.content);
    }),
  getCertificates: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/certificates",
        operationId: "list_certificates",
        summary: "List the certificates added to the trusted ones.",
        tags: ["certificates"],
        protect: true,
      },
    })
    .output(
      z.array(
        z.object({
          fileName: z.string(),
          isValid: z.boolean().describe("False when the file is not a readable certificate."),
          subject: z.string().nullable(),
          issuer: z.string().nullable(),
          thumbprint: z.string().nullable(),
          validFrom: z.date().nullable(),
          validTo: z.date().nullable(),
        }),
      ),
    )
    .query(async () => {
      const files = await loadCustomRootCertificatesAsync();
      return files.map(({ fileName, content }) => {
        const certificate = parseCertificate(content);
        return {
          fileName,
          isValid: certificate !== null,
          subject: certificate?.subject ?? null,
          issuer: certificate?.issuer ?? null,
          thumbprint: certificate?.fingerprint256 ?? null,
          validFrom: certificate?.validFromDate ?? null,
          validTo: certificate?.validToDate ?? null,
        };
      });
    }),
  getTrustedHostnames: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "GET",
        path: "/api/v1/certificates/trusted-hostnames",
        operationId: "list_trusted_hostnames",
        summary: "List the host names accepted for a certificate that does not carry them.",
        tags: ["certificates"],
        protect: true,
      },
    })
    .output(z.array(z.object({ hostname: z.string(), thumbprint: z.string() })))
    .query(async ({ ctx }) => {
      return await ctx.db.query.trustedCertificateHostnames.findMany({
        columns: { hostname: true, thumbprint: true },
      });
    }),
  trustHostnameMismatch: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "POST",
        path: "/api/v1/certificates/trusted-hostnames",
        operationId: "trust_certificate_hostname",
        summary: "Accept a certificate for a host name it does not carry.",
        tags: ["certificates"],
        protect: true,
      },
    })
    .input(z.object({ hostname: z.string(), certificate: z.string() }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      // Validate the certificate
      let x509Certificate: X509Certificate;
      try {
        x509Certificate = new X509Certificate(input.certificate);
        logger.info("Adding trusted hostname", {
          subject: x509Certificate.subject,
          issuer: x509Certificate.issuer,
          thumbprint: x509Certificate.fingerprint256,
          hostname: input.hostname,
        });
      } catch {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Invalid certificate",
        });
      }

      await ctx.db.insert(trustedCertificateHostnames).values({
        hostname: input.hostname,
        thumbprint: x509Certificate.fingerprint256,
        certificate: input.certificate,
      });

      logger.info("Added trusted hostname", {
        subject: x509Certificate.subject,
        issuer: x509Certificate.issuer,
        thumbprint: x509Certificate.fingerprint256,
        hostname: input.hostname,
      });
    }),
  removeTrustedHostname: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/certificates/trusted-hostnames",
        operationId: "delete_trusted_hostname",
        summary: "Stop accepting a certificate for a host name it does not carry.",
        tags: ["certificates"],
        protect: true,
      },
      confirm: "Stop trusting this certificate for the host name?",
    })
    .input(z.object({ hostname: z.string(), thumbprint: z.string() }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ ctx, input }) => {
      logger.info("Removing trusted hostname", {
        hostname: input.hostname,
        thumbprint: input.thumbprint,
      });
      const dbResult = await ctx.db
        .delete(trustedCertificateHostnames)
        .where(
          and(
            eq(trustedCertificateHostnames.hostname, input.hostname),
            eq(trustedCertificateHostnames.thumbprint, input.thumbprint),
          ),
        );

      logger.info("Removed trusted hostname", {
        hostname: input.hostname,
        thumbprint: input.thumbprint,
        count: dbResult.changes,
      });
    }),
  removeCertificate: permissionRequiredProcedure
    .requiresPermission("other-manage-certificates")
    .meta({
      openapi: {
        method: "DELETE",
        path: "/api/v1/certificates",
        operationId: "delete_certificate",
        summary: "Delete a trusted certificate and the host names accepted for it.",
        tags: ["certificates"],
        protect: true,
      },
      confirm: "Delete this trusted certificate?",
    })
    .input(z.object({ fileName: certificateValidFileNameSchema }))
    .output(documentedOutput(z.void()))
    .mutation(async ({ input, ctx }) => {
      logger.info("Removing trusted certificate", {
        fileName: input.fileName,
      });

      const certificate = await removeCustomRootCertificateAsync(input.fileName);
      if (!certificate) return;

      // Delete all trusted hostnames for this certificate
      await ctx.db
        .delete(trustedCertificateHostnames)
        .where(eq(trustedCertificateHostnames.thumbprint, certificate.fingerprint256));

      logger.info("Removed trusted certificate", {
        fileName: input.fileName,
        subject: certificate.subject,
        issuer: certificate.issuer,
      });
    }),
});
