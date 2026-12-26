import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../context/OrganizationContext";
import { defined } from "../utils/assert";
import { api, type Account } from "../api";

const ACCOUNT_TYPES = [
  { value: "", label: "Alla typer" },
  { value: "ASSET", label: "Tillgång" },
  { value: "LIABILITY", label: "Skuld" },
  { value: "EQUITY", label: "Eget kapital" },
  { value: "REVENUE", label: "Intäkt" },
  { value: "EXPENSE", label: "Kostnad" },
] as const;

const TYPE_LABELS: Record<Account["type"], string> = {
  ASSET: "Tillgång",
  LIABILITY: "Skuld",
  EQUITY: "Eget kapital",
  REVENUE: "Intäkt",
  EXPENSE: "Kostnad",
};

const VAT_OPTIONS = [
  { value: "", label: "Ej klassificerad" },
  { value: "10", label: "Ruta 10 – utgående moms 25 %" },
  { value: "11", label: "Ruta 11 – utgående moms 12 %" },
  { value: "12", label: "Ruta 12 – utgående moms 6 %" },
  { value: "30", label: "Ruta 30 – moms på varuinköp från EU" },
  { value: "31", label: "Ruta 31 – moms på tjänsteinköp från EU" },
  { value: "32", label: "Ruta 32 – moms på varuinköp i Sverige" },
  { value: "33", label: "Ruta 33 – moms på tjänsteinköp i Sverige eller utanför EU" },
  { value: "48", label: "Ruta 48 – ingående moms" },
  { value: "50", label: "Ruta 50 – moms på import" },
  { value: "EXCLUDED", label: "Ingår inte i momsdeklarationen" },
] as const;

export function AccountList() {
  const { organization } = useOrganization();
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<string | null>(null);

  // Create account form state
  const [newNumber, setNewNumber] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<Account["type"]>("EXPENSE");
  const [newIsVat, setNewIsVat] = useState(false);
  const [newVatBox, setNewVatBox] = useState<NonNullable<Account["vatBox"]> | "">("");
  const [formError, setFormError] = useState<string | null>(null);

  // Edit account form state
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState<Account["type"]>("EXPENSE");
  const [editIsVat, setEditIsVat] = useState(false);
  const [editVatBox, setEditVatBox] = useState<NonNullable<Account["vatBox"]> | "">("");
  const [editError, setEditError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["accounts", organization?.id, showAll],
    queryFn: () => api.getAccounts(defined(organization).id, !showAll),
    enabled: !!organization,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.createAccount(defined(organization).id, {
        number: newNumber,
        name: newName,
        type: newType,
        isVatAccount: newIsVat,
        vatBox: newIsVat ? newVatBox || null : null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts", organization?.id] });
      queryClient.invalidateQueries({ queryKey: ["vat-report", organization?.id] });
      queryClient.invalidateQueries({ queryKey: ["vat-declaration", organization?.id] });
      setNewNumber("");
      setNewName("");
      setNewType("EXPENSE");
      setNewIsVat(false);
      setNewVatBox("");
      setShowCreateForm(false);
      setFormError(null);
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const deactivateMutation = useMutation({
    mutationFn: (accountNumber: string) =>
      api.deactivateAccount(defined(organization).id, accountNumber),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts", organization?.id] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (params: {
      accountNumber: string;
      data: {
        name?: string;
        type?: Account["type"];
        isVatAccount?: boolean;
        vatBox?: Account["vatBox"];
      };
    }) => api.updateAccount(defined(organization).id, params.accountNumber, params.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts", organization?.id] });
      queryClient.invalidateQueries({ queryKey: ["vat-report", organization?.id] });
      queryClient.invalidateQueries({ queryKey: ["vat-declaration", organization?.id] });
      setEditingAccount(null);
      setEditError(null);
    },
    onError: (err: Error) => setEditError(err.message),
  });

  const startEditing = (account: Account) => {
    setEditingAccount(account.number);
    setEditName(account.name);
    setEditType(account.type);
    setEditIsVat(account.isVatAccount || !!account.vatBox);
    setEditVatBox(account.vatBox ?? "");
    setEditError(null);
  };

  const accounts = data?.data ?? [];

  const filtered = accounts.filter((a) => {
    if (typeFilter && a.type !== typeFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return a.number.includes(q) || a.name.toLowerCase().includes(q);
    }
    return true;
  });

  if (isLoading) return <div className="loading">Laddar konton...</div>;
  if (error) return <div className="error">Fel: {(error as Error).message}</div>;

  return (
    <div className="card">
      <div className="flex justify-between items-center mb-2">
        <h2>Kontoplan</h2>
        <button onClick={() => setShowCreateForm(!showCreateForm)}>
          {showCreateForm ? "Stäng" : "+ Nytt konto"}
        </button>
      </div>
      <p>
        En momskoppling gäller hela kontot. Använd separata konton när belopp ska till olika rutor.
      </p>

      {showCreateForm && (
        <div
          className="card"
          style={{ background: "var(--color-bg-subtle)", marginBottom: "1rem" }}
        >
          <h3 style={{ fontSize: "1rem", marginBottom: "0.75rem" }}>Skapa nytt konto</h3>
          {formError && <div className="error">{formError}</div>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              createMutation.mutate();
            }}
          >
            <div className="flex gap-2 mb-1">
              <div className="form-group" style={{ flex: 1 }}>
                <label htmlFor="acc-number">Kontonummer</label>
                <input
                  id="acc-number"
                  type="text"
                  value={newNumber}
                  onChange={(e) => setNewNumber(e.target.value)}
                  placeholder="1000-9999"
                  required
                  pattern="[0-9]{4}"
                  title="Fyra siffror"
                />
              </div>
              <div className="form-group" style={{ flex: 2 }}>
                <label htmlFor="acc-name">Kontonamn</label>
                <input
                  id="acc-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="T.ex. Kassa"
                  required
                />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label htmlFor="acc-type">Typ</label>
                <select
                  id="acc-type"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as Account["type"])}
                >
                  <option value="ASSET">Tillgång</option>
                  <option value="LIABILITY">Skuld</option>
                  <option value="EQUITY">Eget kapital</option>
                  <option value="REVENUE">Intäkt</option>
                  <option value="EXPENSE">Kostnad</option>
                </select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 400 }}
              >
                <input
                  type="checkbox"
                  checked={newIsVat}
                  onChange={(e) => setNewIsVat(e.target.checked)}
                  style={{ width: "auto" }}
                />
                Momskonto
              </label>
              {newIsVat && (
                <label>
                  Momskoppling
                  <select
                    value={newVatBox}
                    onChange={(e) => setNewVatBox(e.target.value as typeof newVatBox)}
                  >
                    {VAT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div style={{ marginLeft: "auto" }}>
                <button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Skapar..." : "Skapa konto"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <div className="flex gap-2 mb-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Sök konto..."
          style={{ flex: 1 }}
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          style={{ width: "auto" }}
        >
          {ACCOUNT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontWeight: 400,
            whiteSpace: "nowrap",
          }}
        >
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll(e.target.checked)}
            style={{ width: "auto" }}
          />
          Visa inaktiva
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">Inga konton hittades.</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Nummer</th>
              <th scope="col">Namn</th>
              <th scope="col">Typ</th>
              <th scope="col">Moms</th>
              <th scope="col">Status</th>
              <th scope="col"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((account) => (
              <tr key={account.number} style={!account.isActive ? { opacity: 0.5 } : undefined}>
                <td>
                  <strong>{account.number}</strong>
                </td>
                {editingAccount === account.number ? (
                  <>
                    <td>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        style={{ width: "100%", padding: "0.25rem" }}
                      />
                    </td>
                    <td>
                      <select
                        value={editType}
                        onChange={(e) => setEditType(e.target.value as Account["type"])}
                        style={{ width: "100%", padding: "0.25rem" }}
                      >
                        <option value="ASSET">Tillgång</option>
                        <option value="LIABILITY">Skuld</option>
                        <option value="EQUITY">Eget kapital</option>
                        <option value="REVENUE">Intäkt</option>
                        <option value="EXPENSE">Kostnad</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={editIsVat}
                        onChange={(e) => setEditIsVat(e.target.checked)}
                        style={{ width: "auto" }}
                      />
                      {editIsVat && (
                        <label>
                          Momskoppling
                          <select
                            value={editVatBox}
                            onChange={(e) => setEditVatBox(e.target.value as typeof editVatBox)}
                          >
                            {VAT_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </td>
                    <td>{account.isActive ? "Aktiv" : "Inaktiv"}</td>
                    <td>
                      <div className="flex gap-1">
                        <button
                          className="secondary"
                          style={{ padding: "0.25rem 0.5rem", fontSize: "0.85rem" }}
                          disabled={updateMutation.isPending}
                          onClick={() => {
                            setEditError(null);
                            updateMutation.mutate({
                              accountNumber: account.number,
                              data: {
                                name: editName,
                                type: editType,
                                isVatAccount: editIsVat,
                                vatBox: editIsVat ? editVatBox || null : null,
                              },
                            });
                          }}
                        >
                          {updateMutation.isPending ? "Sparar..." : "Spara"}
                        </button>
                        <button
                          className="secondary"
                          style={{ padding: "0.25rem 0.5rem", fontSize: "0.85rem" }}
                          onClick={() => {
                            setEditingAccount(null);
                            setEditError(null);
                          }}
                        >
                          Avbryt
                        </button>
                      </div>
                      {editError && (
                        <div style={{ color: "red", fontSize: "0.8rem" }}>{editError}</div>
                      )}
                    </td>
                  </>
                ) : (
                  <>
                    <td>{account.name}</td>
                    <td>{TYPE_LABELS[account.type]}</td>
                    <td>
                      {account.isVatAccount || account.vatBox
                        ? VAT_OPTIONS.find((option) => option.value === (account.vatBox ?? ""))
                            ?.label
                        : "Nej"}
                    </td>
                    <td>{account.isActive ? "Aktiv" : "Inaktiv"}</td>
                    <td>
                      <div className="flex gap-1">
                        {account.isActive && (
                          <>
                            <button
                              className="secondary"
                              style={{ padding: "0.25rem 0.5rem", fontSize: "0.85rem" }}
                              onClick={() => startEditing(account)}
                            >
                              Redigera
                            </button>
                            <button
                              className="secondary"
                              style={{ padding: "0.25rem 0.5rem", fontSize: "0.85rem" }}
                              onClick={() => {
                                if (
                                  confirm(`Inaktivera konto ${account.number} ${account.name}?`)
                                ) {
                                  deactivateMutation.mutate(account.number);
                                }
                              }}
                            >
                              Inaktivera
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p style={{ marginTop: "1rem", color: "var(--color-text-muted)", fontSize: "0.85rem" }}>
        Visar {filtered.length} av {accounts.length} konton
      </p>
    </div>
  );
}
