import { useQuery } from '@tanstack/react-query';
import { participantService } from '../services/participantService';

export function usePublicParticipant(token: string | undefined) {
  const query = useQuery({
    queryKey: ['public-participant', token],
    queryFn: () => participantService.getParticipant(token ?? ''),
    enabled: !!token,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    isInvalidToken: participantService.isInvalidToken(query.error),
    refetch: query.refetch,
  };
}
