import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AnalysisListQuery } from "@/api";

export const analysisKeys = {
  all: ["analyses"] as const,
  list: (q: AnalysisListQuery) => ["analyses", "list", q] as const,
  detail: (id: string) => ["analyses", "detail", id] as const,
  stats: ["analyses", "stats"] as const,
};

export const useStats = () => useQuery({ queryKey: analysisKeys.stats, queryFn: () => api.getStats() });

export const useAnalysisList = (q: AnalysisListQuery) =>
  useQuery({ queryKey: analysisKeys.list(q), queryFn: () => api.listAnalyses(q), placeholderData: keepPreviousData });

export const useAnalysis = (id: string) =>
  useQuery({ queryKey: analysisKeys.detail(id), queryFn: () => api.getAnalysis(id) });

export function useCreateAnalysis() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, signal }: { file: File; signal?: AbortSignal }) => api.createAnalysis(file, signal),
    onSuccess: (analysis) => {
      qc.setQueryData(analysisKeys.detail(analysis.id), analysis);
      void qc.invalidateQueries({ queryKey: analysisKeys.all });
    },
  });
}

export function useDeleteAnalysis() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteAnalysis(id),
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: analysisKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: analysisKeys.all });
    },
  });
}
