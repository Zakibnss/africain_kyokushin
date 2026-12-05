import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { RoleGuard } from './components/auth/RoleGuard';
import { useAuth } from './hooks/useAuth';
import { LoginPage } from './pages/auth/LoginPage';
import { AccountingDashboardPage } from './pages/accounting/AccountingDashboardPage';
import { UsersManagementPage } from './pages/admin/UsersManagementPage';
import { QrCodesPage } from './pages/admin/QrCodesPage';
import { AccommodationHomePage } from './pages/accommodation/AccommodationHomePage';
import { AssignRoomPage } from './pages/accommodation/AssignRoomPage';
import { AssignRoomMultiPage } from './pages/accommodation/AssignRoomMultiPage';
import { BlocksRoomsPage } from './pages/accommodation/BlocksRoomsPage';
import { MemberAccommodationPage } from './pages/accommodation/MemberAccommodationPage';
import { RoomDetailPage } from './pages/accommodation/RoomDetailPage';
import { SearchAccommodationPage } from './pages/accommodation/SearchAccommodationPage';
import { MemberDetailPage } from './pages/members/MemberDetailPage';
import { MemberFormPage } from './pages/members/MemberFormPage';
import { MembersImportPage } from './pages/members/MembersImportPage';
import { MembersListPage } from './pages/members/MembersListPage';
import { CollectivePaymentPage } from './pages/payments/CollectivePaymentPage';
import { IndividualPaymentPage } from './pages/payments/IndividualPaymentPage';
import { MemberPaymentHistoryPage } from './pages/payments/MemberPaymentHistoryPage';
import { PaymentRatesPage } from './pages/payments/PaymentRatesPage';
import { PaymentsHomePage } from './pages/payments/PaymentsHomePage';
import { TransactionDetailPage } from './pages/payments/TransactionDetailPage';
import { PaymentStatusPage } from './pages/payment-status/PaymentStatusPage';
import { ReportsPage } from './pages/reports/ReportsPage';
import { GenerateCollectiveReceiptsPage } from './pages/receipts/GenerateCollectiveReceiptsPage';
import { GenerateReceiptPage } from './pages/receipts/GenerateReceiptPage';
import { ReceiptDetailPage } from './pages/receipts/ReceiptDetailPage';
import { ReceiptPrintPage } from './pages/receipts/ReceiptPrintPage';
import { ReceiptsHomePage } from './pages/receipts/ReceiptsHomePage';
import { ReceiptsListPage } from './pages/receipts/ReceiptsListPage';
import { ParticipantScanPage } from './pages/public/ParticipantScanPage';
import { CateringHomePage } from './pages/catering/CateringHomePage';
import { CateringReportsPage } from './pages/catering/CateringReportsPage';
import { CateringScanPage } from './pages/catering/CateringScanPage';
import { NewPaymentPage } from './pages/payments/NewPaymentPage';
import { homeForRoles } from './types/auth';

function HomeRedirect(): React.JSX.Element {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Chargement…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  const home = homeForRoles(user.roles);
  if (!home) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Aucun rôle assigné</h1>
          <p className="mt-2 text-sm text-slate-600">
            Aucun rôle assigné, contactez l'administrateur.
          </p>
        </div>
      </div>
    );
  }

  return <Navigate to={home} replace />;
}

export default function App(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/scan/:registration_id" element={<ParticipantScanPage />} />

      <Route
        path="/admin/users"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin']}>
              <UsersManagementPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/qr-codes"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'member_manager']}>
              <QrCodesPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/catering"
        element={
          <ProtectedRoute>
            <CateringHomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/catering/scan"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'catering_manager']}>
              <CateringScanPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/catering/reports"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'catering_manager', 'finance_manager']}>
              <CateringReportsPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation"
        element={
          <ProtectedRoute>
            <AccommodationHomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/blocks"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'accommodation_manager']}>
              <BlocksRoomsPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/assign"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'accommodation_manager']}>
              <AssignRoomPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/search"
        element={
          <ProtectedRoute>
            <SearchAccommodationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/room/:id"
        element={
          <ProtectedRoute>
            <RoomDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/room/:id/assign-multi"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'accommodation_manager']}>
              <AssignRoomMultiPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/accommodation/member/:id"
        element={
          <ProtectedRoute>
            <MemberAccommodationPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments"
        element={
          <ProtectedRoute>
            <PaymentsHomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/individual"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <IndividualPaymentPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/new"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <NewPaymentPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/collective"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <CollectivePaymentPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/member"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <MemberPaymentHistoryPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/member/:id"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <MemberPaymentHistoryPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/rates"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'finance_manager']}>
              <PaymentRatesPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payments/transactions/:id"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <TransactionDetailPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/payment-status"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager', 'member_manager']}>
              <PaymentStatusPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'finance_manager', 'cashier']}>
              <ReportsPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <ReceiptsHomePage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts/generate"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <GenerateReceiptPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts/collective/:txId"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <GenerateCollectiveReceiptsPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts/list"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <ReceiptsListPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts/:id/print"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <ReceiptPrintPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/receipts/:id"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'cashier', 'finance_manager']}>
              <ReceiptDetailPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/accounting"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'finance_manager', 'cashier']}>
              <AccountingDashboardPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/members"
        element={
          <ProtectedRoute>
            <MembersListPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/members/new"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'member_manager']}>
              <MemberFormPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/members/import"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'member_manager']}>
              <MembersImportPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/members/:id/edit"
        element={
          <ProtectedRoute>
            <RoleGuard roles={['admin', 'member_manager']}>
              <MemberFormPage />
            </RoleGuard>
          </ProtectedRoute>
        }
      />
      <Route
        path="/members/:id"
        element={
          <ProtectedRoute>
            <MemberDetailPage />
          </ProtectedRoute>
        }
      />

      <Route path="/" element={<HomeRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
