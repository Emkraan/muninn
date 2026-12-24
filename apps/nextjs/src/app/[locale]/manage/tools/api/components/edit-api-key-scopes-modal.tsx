"use client";

import { useMemo } from "react";
import { MultiSelect, Stack, Switch, TextInput } from "@mantine/core";
import { z } from "zod/v4";

import { clientApi } from "@homarr/api/client";
import { revalidatePathActionAsync } from "@homarr/common/client";
import type { GroupPermissionKey } from "@homarr/definitions";
import { groupPermissionKeys } from "@homarr/definitions";
import { useZodForm } from "@homarr/form";
import { createModal, ModalFormFooter } from "@homarr/modals";
import { showErrorNotification, showSuccessNotification } from "@homarr/notifications";
import { useI18n, useScopedI18n } from "@homarr/translation/client";

import { scopeOption } from "./create-api-key-modal";

const formSchema = z
  .object({ fullAccess: z.boolean(), scopes: z.array(z.string()) })
  .refine(({ fullAccess, scopes }) => fullAccess || scopes.length > 0, { path: ["scopes"] });

// "admin" includes every other scope, so the switch stands for it and the list leaves it out.
const selectableScopes = groupPermissionKeys.filter((permission) => permission !== "admin");

export const EditApiKeyScopesModal = createModal<{ id: string; name: string; scopes: string[] }>(
  ({ actions, innerProps }) => {
    const t = useScopedI18n("management.page.tool.api.tab.apiKey");
    const tRoot = useI18n();

    // A key without scopes is from before they existed and may do everything.
    const hasFullAccess = innerProps.scopes.length === 0 || innerProps.scopes.includes("admin");
    const form = useZodForm(formSchema, {
      initialValues: hasFullAccess
        ? { fullAccess: true, scopes: [...selectableScopes] }
        : { fullAccess: false, scopes: innerProps.scopes },
    });

    const scopeOptions = useMemo(() => selectableScopes.map((permission) => scopeOption(permission)), []);

    const { mutate, isPending } = clientApi.apiKeys.update.useMutation({
      async onSuccess() {
        actions.closeModal();
        showSuccessNotification({ message: tRoot("common.notification.update.success") });
        await revalidatePathActionAsync("/manage/tools/api");
      },
      onError(error) {
        showErrorNotification({ title: tRoot("common.notification.update.error"), message: error.message });
      },
    });

    const handleSubmit = (values: z.infer<typeof formSchema>) => {
      // Values originate from groupPermissionKeys, so the cast is safe.
      mutate({ id: innerProps.id, scopes: values.fullAccess ? ["admin"] : (values.scopes as GroupPermissionKey[]) });
    };

    return (
      <form onSubmit={form.onSubmit(handleSubmit)}>
        <Stack gap="md">
          <TextInput label={t("create.field.name.label")} value={innerProps.name} disabled readOnly />
          <Switch
            label={t("editScopes.fullAccess.label")}
            description={t("editScopes.fullAccess.description")}
            data-autofocus
            {...form.getInputProps("fullAccess", { type: "checkbox" })}
          />
          {!form.values.fullAccess && (
            <MultiSelect
              label={t("create.field.scopes.label")}
              description={t("editScopes.description")}
              data={scopeOptions}
              searchable
              clearable
              {...form.getInputProps("scopes")}
            />
          )}
          <ModalFormFooter
            onCancel={actions.closeModal}
            loading={isPending}
            submitLabel={tRoot("common.action.saveChanges")}
          />
        </Stack>
      </form>
    );
  },
).withOptions({
  defaultTitle(t) {
    return t("management.page.tool.api.tab.apiKey.editScopes.title");
  },
});
