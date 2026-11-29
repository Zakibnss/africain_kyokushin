import { useContext } from 'react';
import { AuthContext } from '../contexts/AuthContext';

export function useAuth(): NonNullable<React.ContextType<typeof AuthContext>> {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth doit être utilisé dans un AuthProvider.');
  }
  return context;
}
