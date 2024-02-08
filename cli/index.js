import Node from "../src";

export default async (args) => {
  const schema = {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "type": "object",
    "properties": {
      "env": {
        "type": "object",
        "properties": {
          "CDK_DEFAULT_ACCOUNT": {
            "type": "string",
            "description": "AWS Account ID"
          },
          "CDK_DEFAULT_REGION": {
            "type": "string",
            "description": "AWS Region"
          },
          "OPTIONAL_KEY_1": {
            "type": "string",
            "description": "Optional Key 1"
          },
          "OPTIONAL_KEY_2": {
            "type": "string",
            "description": "Optional Key 1",
            "default": "default value"
          }          
        },
        "required": [
          "CDK_DEFAULT_ACCOUNT",
          "CDK_DEFAULT_REGION"
        ],
        "oneOf": [
          {
            "properties": {
              "AWS_PROFILE": {
                "type": "string",
                "description": "AWS Profile Name"
              }
            },
            "required": [
              "AWS_PROFILE"
            ]
          },
          {
            "properties": {
              "AWS_ACCESS_KEY_ID": {
                "type": "string",
                "description": "AWS Access Key ID"
              },
              "AWS_SECRET_ACCESS_KEY": {
                "type": "string",
                "description": "AWS Secret Access Key"
              },
              "AWS_SESSION_TOKEN": {
                "type": "string",
                "description": "AWS Session Token"
              }
            },
            "required": [
              "AWS_ACCESS_KEY_ID",
              "AWS_SECRET_ACCESS_KEY",
              "AWS_SESSION_TOKEN"
            ]
          }
        ]
      },
      "data": {
        "type": "object",
        "properties": {
          "stack_name": {
            "type": "string",
            "description": "CloudFormation Stack Name"
          },
          "cluster_name": {
            "type": "string",
            "description": "EKS Cluster Name"
          },
          "image_uri": {
            "type": "string",
            "description": "Docker Image URI"
          },
          "role_name": {
            "type": "string",
            "description": "IAM Role Name to apply to the EKS Cluster"
          }
        },
        "required": [
          "stack_name",
          "cluster_name",
          "image_uri",
          "role_name"
        ]
      }
    },
    "required": [
      "env",
      "data"
    ]
  };

  const result = await Node({ schema });
  console.log(result);
}