using graphnotelm.Core.Models;
using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Infrastructure.Repository.Contracts;
using graphnotelm.Utils;

namespace graphnotelm.Core.Services
{
    // Saved note positions for the graph view, so a graph reopens exactly as it was arranged.
    public class GraphLayoutService : IGraphLayoutService
    {
        // A save carries every note on screen; this bounds what one request can write.
        public const int MaxPositionsPerSave = 20000;
        // Graph coordinates stay within a few thousand units; anything far beyond is a client bug.
        private const double MaxCoordinate = 1_000_000;

        private readonly INoteGraphAccessService _noteGraphAccessService;
        private readonly IGraphLayoutRepository _graphLayoutRepository;

        public GraphLayoutService(INoteGraphAccessService noteGraphAccessService, IGraphLayoutRepository graphLayoutRepository)
        {
            _noteGraphAccessService = noteGraphAccessService;
            _graphLayoutRepository = graphLayoutRepository;
        }

        public async Task<Result<GetGraphLayoutResponse>> GetLayout(Guid noteGraphId, CancellationToken ct)
        {
            var access = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!access.Success)
                return Result<GetGraphLayoutResponse>.Fail(access.Error!);

            try
            {
                var layouts = await _graphLayoutRepository.GetByGraphAsync(noteGraphId, ct);
                return Result<GetGraphLayoutResponse>.Ok(new GetGraphLayoutResponse { Layouts = layouts });
            }
            catch
            {
                return Result<GetGraphLayoutResponse>.Fail("Failed to load the graph layout.");
            }
        }

        public async Task<Result<SaveGraphLayoutResponse>> SaveLayout(SaveGraphLayoutRequest request, Guid noteGraphId, CancellationToken ct)
        {
            if (!GraphLayoutNames.IsKnown(request.Layout))
                return Result<SaveGraphLayoutResponse>.Fail($"Unknown layout '{request.Layout}'.");
            if (request.Positions.Count > MaxPositionsPerSave)
                return Result<SaveGraphLayoutResponse>.Fail($"A layout save can hold at most {MaxPositionsPerSave} notes.");
            if (request.Positions.Any(p => !IsUsable(p.X) || !IsUsable(p.Y)))
                return Result<SaveGraphLayoutResponse>.Fail("Positions must be finite numbers.");

            var access = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!access.Success)
                return Result<SaveGraphLayoutResponse>.Fail(access.Error!);

            // A note listed twice keeps its last position.
            var positions = request.Positions
                .GroupBy(p => p.NodeId)
                .Select(g => g.Last())
                .ToList();

            try
            {
                await _graphLayoutRepository.SaveManyAsync(noteGraphId, request.Layout, positions, ct);
                return Result<SaveGraphLayoutResponse>.Ok(new SaveGraphLayoutResponse { Layout = request.Layout, Saved = positions.Count });
            }
            catch
            {
                return Result<SaveGraphLayoutResponse>.Fail("Failed to save the graph layout.");
            }
        }

        public async Task<Result<SaveGraphLayoutResponse>> ResetLayout(Guid noteGraphId, string layout, CancellationToken ct)
        {
            if (!GraphLayoutNames.IsKnown(layout))
                return Result<SaveGraphLayoutResponse>.Fail($"Unknown layout '{layout}'.");

            var access = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!access.Success)
                return Result<SaveGraphLayoutResponse>.Fail(access.Error!);

            try
            {
                await _graphLayoutRepository.DeleteLayoutAsync(noteGraphId, layout, ct);
                return Result<SaveGraphLayoutResponse>.Ok(new SaveGraphLayoutResponse { Layout = layout, Saved = 0 });
            }
            catch
            {
                return Result<SaveGraphLayoutResponse>.Fail("Failed to reset the graph layout.");
            }
        }

        private static bool IsUsable(double value) => double.IsFinite(value) && Math.Abs(value) <= MaxCoordinate;
    }
}
