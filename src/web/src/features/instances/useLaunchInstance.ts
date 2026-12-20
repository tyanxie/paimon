import { useNavigate } from "react-router";
import { showToast } from "../../components/ui/Toast";
import { useWorkspaces } from "../../stores/useWorkspaces";

export function useLaunchInstance() {
  const navigate = useNavigate();
  const launchInstance = useWorkspaces((s) => s.launchInstance);
  const launchingTarget = useWorkspaces((s) => s.launchingTarget);

  async function launch(
    edgeId: string,
    cwd: string,
    onError: (message: string) => void = (message) =>
      showToast(message, "error"),
  ) {
    const result = await launchInstance(edgeId, cwd);
    if (!result) return false;
    if ("error" in result) {
      onError(result.error);
      return false;
    }
    navigate(`/instance/${result.instanceId}`);
    return true;
  }

  return { launch, launchingTarget };
}
