export {
  AuthProvider,
  computeCapabilitiesFromContext,
  computeDefaultVisiblePages,
  useAuth,
} from './model/AuthProvider';
export type {
  AuthContextValue,
  OoruLoRoleCode,
  UserCapabilities,
  VisibleNavPages,
  WorkspaceMode,
} from './model/AuthProvider';
export { AuthModal } from './ui/AuthModal';
export { WORKSPACE_ROUTES, WorkspaceSwitcherModal } from './ui/WorkspaceSwitcherModal';
export { checkHasPermission, computePermissionsFromRoles } from '@/shared/lib/permissions';
export type { OoruLoPermission } from '@/shared/lib/permissions';
export { SignInMethodsCard } from './ui/SignInMethodsCard';
