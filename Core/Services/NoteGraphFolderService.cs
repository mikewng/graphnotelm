using graphnotelm.Infrastructure.Contracts;
using graphnotelm.Core.Models;
using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Models.Mappers;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Infrastructure.Repository.Contracts;
using graphnotelm.Utils;

namespace graphnotelm.Core.Services
{
    public class NoteGraphFolderService : INoteGraphFolderService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly INoteGraphAccessService _noteGraphAccessService;
        private readonly INoteGraphRepository _noteGraphRepository;
        private readonly INoteNodeRepository _noteNodeRepository;

        public NoteGraphFolderService(IUnitOfWork unitOfWork, INoteGraphAccessService noteGraphAccessService, INoteGraphRepository noteGraphRepository, INoteNodeRepository noteNodeRepository)
        {
            _unitOfWork = unitOfWork;
            _noteGraphAccessService = noteGraphAccessService;
            _noteGraphRepository = noteGraphRepository;
            _noteNodeRepository = noteNodeRepository;
        }

        public async Task<Result<GetFolderListResponse>> GetFolderListByGraphId(Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<GetFolderListResponse>.Fail(graphDataResult.Error!);

            return Result<GetFolderListResponse>.Ok(new GetFolderListResponse
            {
                Folders = graphDataResult.Value!.Folders
            });
        }

        public async Task<Result<CreateFolderResponse>> CreateFolderByGraphId(CreateFolderRequest createFolderRequest, Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<CreateFolderResponse>.Fail(graphDataResult.Error!);

            if (string.IsNullOrWhiteSpace(createFolderRequest.FolderName))
                return Result<CreateFolderResponse>.Fail("Failed to create: Folder name was empty.");

            var graphData = graphDataResult.Value!;
            var folderId = Guid.NewGuid();
            var newFolder = createFolderRequest.ToFolderDefinition();
            // New folders go to the end of the sidebar.
            newFolder.Order = graphData.Folders.Count == 0 ? 0 : graphData.Folders.Values.Max(f => f.Order) + 1;
            graphData.Folders[folderId] = newFolder;

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                return Result<CreateFolderResponse>.Ok(newFolder.ToCreateFolderResponse(folderId));
            }
            catch
            {
                return Result<CreateFolderResponse>.Fail("Failed to create folder.");
            }
        }

        public async Task<Result<EditFolderResponse>> EditFolderByIds(EditFolderRequest editFolderRequest, Guid noteGraphId, Guid folderId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<EditFolderResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            if (!graphData.Folders.TryGetValue(folderId, out var folder))
                return Result<EditFolderResponse>.Fail("Folder not found.");

            editFolderRequest.ApplyTo(folder);

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                return Result<EditFolderResponse>.Ok(new EditFolderResponse());
            }
            catch
            {
                return Result<EditFolderResponse>.Fail("Failed to update folder.");
            }
        }

        public async Task<Result<DeleteFolderResponse>> DeleteFolderByIds(Guid noteGraphId, Guid folderId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<DeleteFolderResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            if (!graphData.Folders.TryGetValue(folderId, out var folder))
                return Result<DeleteFolderResponse>.Fail("Folder not found.");

            graphData.Folders.Remove(folderId);

            // Deleting a folder unfiles its members rather than deleting the nodes.
            // Only the folder's members are loaded and rewritten.
            var affectedNodes = new List<NoteNode>();
            foreach (var node in await _noteNodeRepository.GetNodesByFolderAsync(noteGraphId, folderId, ct))
            {
                node.FolderId = null;
                affectedNodes.Add(node);
            }

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                if (affectedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, affectedNodes);
                return Result<DeleteFolderResponse>.Ok(folder.ToDeleteFolderResponse());
            }
            catch
            {
                return Result<DeleteFolderResponse>.Fail("Failed to delete folder.");
            }
        }

        public async Task<Result<ReorderFoldersResponse>> ReorderFolders(ReorderFoldersRequest request, Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<ReorderFoldersResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            var ids = request.FolderIds ?? new List<Guid>();

            // The new order has to name every folder once: anything else means the client's
            // list is out of date (a folder was added or deleted elsewhere).
            if (ids.Count != graphData.Folders.Count
                || ids.Distinct().Count() != ids.Count
                || ids.Any(id => !graphData.Folders.ContainsKey(id)))
                return Result<ReorderFoldersResponse>.Fail("The folder list has changed. Reload and try again.");

            for (var i = 0; i < ids.Count; i++)
                graphData.Folders[ids[i]].Order = i;

            try
            {
                await _noteGraphRepository.SaveAsync(graphData);
                return Result<ReorderFoldersResponse>.Ok(new ReorderFoldersResponse { FolderIds = ids });
            }
            catch
            {
                return Result<ReorderFoldersResponse>.Fail("Failed to reorder folders.");
            }
        }

        public async Task<Result<MoveNodeToFolderResponse>> MoveNodeToFolder(MoveNodeToFolderRequest request, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            // Folder definitions live on the document; only the one node is loaded.
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<MoveNodeToFolderResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (node is null)
                return Result<MoveNodeToFolderResponse>.Fail("Node not found in graph.");
            if (request.FolderId.HasValue && !graphData.Folders.ContainsKey(request.FolderId.Value))
                return Result<MoveNodeToFolderResponse>.Fail("Folder not found in graph.");

            node.FolderId = request.FolderId;

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, node);
                return Result<MoveNodeToFolderResponse>.Ok(new MoveNodeToFolderResponse { NodeId = noteNodeId, FolderId = request.FolderId });
            }
            catch
            {
                return Result<MoveNodeToFolderResponse>.Fail("Failed to move node to folder.");
            }
        }

        public async Task<Result<MoveNodesToFolderResponse>> MoveNodesToFolder(MoveNodesToFolderRequest request, Guid noteGraphId, CancellationToken ct)
        {
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedFullDocumentAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
                return Result<MoveNodesToFolderResponse>.Fail(graphDataResult.Error!);

            var graphData = graphDataResult.Value!;
            if (request.FolderId.HasValue && !graphData.Folders.ContainsKey(request.FolderId.Value))
                return Result<MoveNodesToFolderResponse>.Fail("Folder not found in graph.");

            var response = new MoveNodesToFolderResponse { FolderId = request.FolderId };
            var updatedNodes = new List<NoteNode>();

            foreach (var nodeId in request.NodeIds)
            {
                if (!graphData.Nodes.TryGetValue(nodeId, out var node) || node.FolderId == request.FolderId)
                {
                    response.SkippedNodeIds.Add(nodeId);
                    continue;
                }

                node.FolderId = request.FolderId;
                updatedNodes.Add(node);
                response.UpdatedNodeIds.Add(nodeId);
            }

            try
            {
                if (updatedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, updatedNodes);

                return Result<MoveNodesToFolderResponse>.Ok(response);
            }
            catch
            {
                return Result<MoveNodesToFolderResponse>.Fail("Failed to move nodes to folder.");
            }
        }
    }
}
