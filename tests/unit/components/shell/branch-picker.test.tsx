import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BranchPicker } from "@/components/shell/branch-picker";
import type { BranchOption } from "@/components/shell/branch-pill";

function response(
  body: unknown,
  init: { ok?: boolean; status?: number } = {},
): Response {
  const ok = init.ok ?? true;
  return {
    ok,
    status: init.status ?? (ok ? 200 : 400),
    json: async () => body,
  } as unknown as Response;
}

const OPTIONS: BranchOption[] = [
  { branchId: "b1", branchName: "Sucursal Norte", role: "admin" },
  { branchId: "b2", branchName: "Sucursal Sur", role: "employee" },
];

const fetchMock = vi.fn();

// Cambiar de sucursal re-emite la cookie: el picker recarga el documento para
// descartar el estado del router del cliente, que quedó de antes de elegir.
const location = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", location);
});

afterEach(() => {
  vi.unstubAllGlobals();
  location.replace.mockReset();
});

describe("BranchPicker", () => {
  it("explains when the user has no branches assigned", () => {
    render(<BranchPicker options={[]} />);
    expect(
      screen.getByText(
        "No tenés sucursales asignadas. Pedile al administrador que te agregue a una.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders one button per branch with its role", () => {
    render(<BranchPicker options={OPTIONS} />);

    const norte = screen.getByRole("button", { name: /Sucursal Norte/ });
    expect(norte).toHaveTextContent("admin");
    expect(norte).toHaveTextContent("Entrar →");

    const sur = screen.getByRole("button", { name: /Sucursal Sur/ });
    expect(sur).toHaveTextContent("employee");
  });

  it("selecciona una sucursal, recarga el documento y mantiene el estado cargando", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(response({ ok: true }));
    render(<BranchPicker options={OPTIONS} />);

    await user.click(screen.getByRole("button", { name: /Sucursal Sur/ }));

    await waitFor(() => expect(location.replace).toHaveBeenCalledWith("/"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/switch-branch",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ branchId: "b2" }),
      }),
    );
    // Hasta que la página nueva reemplace a esta, el botón en «Entrando…» es
    // la única señal de que todavía se está cargando.
    expect(screen.getByText("Entrando…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sucursal Norte/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Sucursal Sur/ })).toBeDisabled();
  });

  it("shows the pending label and disables the buttons while selecting", async () => {
    const user = userEvent.setup();
    let resolve: (value: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise<Response>((done) => (resolve = done)),
    );
    render(<BranchPicker options={OPTIONS} />);

    await user.click(screen.getByRole("button", { name: /Sucursal Norte/ }));

    expect(screen.getByText("Entrando…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sucursal Sur/ })).toBeDisabled();

    await act(async () => {
      resolve(response({ ok: true }));
    });
    await waitFor(() => expect(location.replace).toHaveBeenCalledWith("/"));
  });

  it("surfaces the API error and stays on the picker", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(response({ error: "forbidden" }, { ok: false }));
    render(<BranchPicker options={OPTIONS} />);

    await user.click(screen.getByRole("button", { name: /Sucursal Norte/ }));

    expect(
      await screen.findByText("No podés entrar a esa sucursal."),
    ).toBeInTheDocument();
    expect(location.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Sucursal Norte/ })).toBeEnabled();
  });

  it("surfaces a network failure", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new Error("offline"));
    render(<BranchPicker options={OPTIONS} />);

    await user.click(screen.getByRole("button", { name: /Sucursal Norte/ }));

    expect(
      await screen.findByText("No se pudo seleccionar la sucursal."),
    ).toBeInTheDocument();
    expect(location.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Sucursal Norte/ })).toBeEnabled();
  });
});
