import { useQuery } from '@tanstack/react-query';
import { participantService } from '../services/participantService';

export function usePublicParticipant(registrationId: string | undefined) {
  const query = useQuery({
    queryKey: ['public-participant', registrationId],
    queryFn: () => participantService.getParticipant(registrationId ?? ''),
    enabled: !!registrationId,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    errorCode: participantService.errorCode(query.error),
    refetch: query.refetch,
  };
}
