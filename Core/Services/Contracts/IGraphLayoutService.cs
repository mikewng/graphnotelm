using graphnotelm.Core.Models.DTOs;
using graphnotelm.Utils;

namespace graphnotelm.Core.Services.Contracts
{
    public interface IGraphLayoutService
    {
        public Task<Result<GetGraphLayoutResponse>> GetLayout(Guid noteGraphId, CancellationToken ct);
        public Task<Result<SaveGraphLayoutResponse>> SaveLayout(SaveGraphLayoutRequest request, Guid noteGraphId, CancellationToken ct);
        public Task<Result<SaveGraphLayoutResponse>> ResetLayout(Guid noteGraphId, string layout, CancellationToken ct);
    }
}
