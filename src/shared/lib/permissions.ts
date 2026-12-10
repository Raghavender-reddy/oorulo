export type OoruLoPermission =
  | 'CATALOG_READ'
  | 'CATALOG_CREATE'
  | 'CATALOG_EDIT'
  | 'INVENTORY_READ'
  | 'INVENTORY_ADJUST'
  | 'WAREHOUSE_PICK'
  | 'WAREHOUSE_PACK'
  | 'WAREHOUSE_RECEIVE'
  | 'DELIVERY_ASSIGN'
  | 'DELIVERY_EXECUTE'
  | 'SUPPORT_MANAGE'
  | 'REFUND_INITIATE'
  | 'REFUND_APPROVE'
  | 'FINANCE_READ'
  | 'FINANCE_JOURNAL'
  | 'SERVICE_CONFIGURE'
  | 'ROLE_MANAGE'
  | 'ORDER_READ_ALL'
  | 'AUDIT_READ'
  | 'PLATFORM_CONFIG';

export const ALL_OORULO_PERMISSIONS: readonly OoruLoPermission[] = [
  'CATALOG_READ',
  'CATALOG_CREATE',
  'CATALOG_EDIT',
  'INVENTORY_READ',
  'INVENTORY_ADJUST',
  'WAREHOUSE_PICK',
  'WAREHOUSE_PACK',
  'WAREHOUSE_RECEIVE',
  'DELIVERY_ASSIGN',
  'DELIVERY_EXECUTE',
  'SUPPORT_MANAGE',
  'REFUND_INITIATE',
  'REFUND_APPROVE',
  'FINANCE_READ',
  'FINANCE_JOURNAL',
  'SERVICE_CONFIGURE',
  'ROLE_MANAGE',
  'ORDER_READ_ALL',
  'AUDIT_READ',
  'PLATFORM_CONFIG',
];

export const ROLE_DEFAULT_PERMISSIONS: Readonly<Record<string, readonly OoruLoPermission[]>> = {
  SUPER_ADMIN: ALL_OORULO_PERMISSIONS,
  ADMIN: [
    'CATALOG_READ',
    'CATALOG_CREATE',
    'CATALOG_EDIT',
    'INVENTORY_READ',
    'INVENTORY_ADJUST',
    'WAREHOUSE_PICK',
    'WAREHOUSE_PACK',
    'WAREHOUSE_RECEIVE',
    'DELIVERY_ASSIGN',
    'SUPPORT_MANAGE',
    'REFUND_INITIATE',
    'SERVICE_CONFIGURE',
    'ROLE_MANAGE',
    'ORDER_READ_ALL',
    'AUDIT_READ',
  ],
  OPERATIONS_MANAGER: [
    'CATALOG_READ',
    'INVENTORY_READ',
    'WAREHOUSE_PICK',
    'WAREHOUSE_PACK',
    'WAREHOUSE_RECEIVE',
    'DELIVERY_ASSIGN',
    'SUPPORT_MANAGE',
    'SERVICE_CONFIGURE',
    'ORDER_READ_ALL',
  ],
  CATALOG_MANAGER: ['CATALOG_READ', 'CATALOG_CREATE', 'CATALOG_EDIT', 'INVENTORY_READ'],
  INVENTORY_MANAGER: [
    'CATALOG_READ',
    'CATALOG_CREATE',
    'CATALOG_EDIT',
    'INVENTORY_READ',
    'INVENTORY_ADJUST',
    'WAREHOUSE_RECEIVE',
  ],
  WAREHOUSE_MANAGER: [
    'CATALOG_READ',
    'INVENTORY_READ',
    'INVENTORY_ADJUST',
    'WAREHOUSE_PICK',
    'WAREHOUSE_PACK',
    'WAREHOUSE_RECEIVE',
    'ORDER_READ_ALL',
  ],
  PICKER_PACKER: ['INVENTORY_READ', 'WAREHOUSE_PICK', 'WAREHOUSE_PACK'],
  DELIVERY_SUPERVISOR: ['DELIVERY_ASSIGN', 'DELIVERY_EXECUTE', 'ORDER_READ_ALL'],
  DELIVERY_PARTNER: ['DELIVERY_EXECUTE'],
  CUSTOMER_SUPPORT: ['SUPPORT_MANAGE', 'REFUND_INITIATE', 'ORDER_READ_ALL'],
  FINANCE_MANAGER: ['FINANCE_READ', 'FINANCE_JOURNAL', 'REFUND_APPROVE', 'ORDER_READ_ALL'],
  CUSTOMER: ['CATALOG_READ'],
};

export function computePermissionsFromRoles(
  roleCodes: readonly string[],
  dbPermissionCodes: readonly string[] = [],
): readonly OoruLoPermission[] {
  const perms = new Set<OoruLoPermission>(['CATALOG_READ']);
  for (const role of roleCodes) {
    const defaults = ROLE_DEFAULT_PERMISSIONS[role];
    if (defaults) {
      for (const p of defaults) {
        perms.add(p);
      }
    }
  }
  for (const code of dbPermissionCodes) {
    if ((ALL_OORULO_PERMISSIONS as readonly string[]).includes(code)) {
      perms.add(code as OoruLoPermission);
    }
  }
  return Array.from(perms);
}

export function checkHasPermission(
  permissions: readonly OoruLoPermission[] | undefined,
  required: OoruLoPermission,
): boolean {
  if (!permissions) return false;
  return permissions.includes(required);
}
