using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Utils;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace graphnotelm.API
{
    [Authorize]
    [ApiController]
    [Route("NoteGraph")]
    public class GraphLayoutController : ControllerBase
    {
        private readonly IGraphLayoutService _graphLayoutService;

        public GraphLayoutController(IGraphLayoutService graphLayoutService)
        {
            _graphLayoutService = graphLayoutService;
        }

        [HttpGet("id/{noteGraphId:guid}/layout")]
        public async Task<ActionResult<Result<GetGraphLayoutResponse>>> GetLayout(Guid noteGraphId, CancellationToken ct)
        {
            var response = await _graphLayoutService.GetLayout(noteGraphId, ct);
            if (!response.Success || response.Value == null)
                return BadRequest(Result<GetGraphLayoutResponse>.Fail(response.Error ?? "Failed to load the graph layout."));

            return Result<GetGraphLayoutResponse>.Ok(response.Value);
        }

        [HttpPut("id/{noteGraphId:guid}/layout")]
        public async Task<ActionResult<Result<SaveGraphLayoutResponse>>> SaveLayout([FromBody] SaveGraphLayoutRequest request, Guid noteGraphId, CancellationToken ct)
        {
            var response = await _graphLayoutService.SaveLayout(request, noteGraphId, ct);
            if (!response.Success || response.Value == null)
                return BadRequest(Result<SaveGraphLayoutResponse>.Fail(response.Error ?? "Failed to save the graph layout."));

            return Result<SaveGraphLayoutResponse>.Ok(response.Value);
        }

        [HttpDelete("id/{noteGraphId:guid}/layout/{layout}")]
        public async Task<ActionResult<Result<SaveGraphLayoutResponse>>> ResetLayout(Guid noteGraphId, string layout, CancellationToken ct)
        {
            var response = await _graphLayoutService.ResetLayout(noteGraphId, layout, ct);
            if (!response.Success || response.Value == null)
                return BadRequest(Result<SaveGraphLayoutResponse>.Fail(response.Error ?? "Failed to reset the graph layout."));

            return Result<SaveGraphLayoutResponse>.Ok(response.Value);
        }
    }
}
